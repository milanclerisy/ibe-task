'use strict';

const { QueryTypes } = require('sequelize');
const { resolveHotels } = require('../lib/resolve-hotels');
const { splitList, parseHotelPairs } = require('../lib/args');
const { wrapTask } = require('../lib/wrap-task');

async function run(options, sequelize, transaction) {
  const pairs = parseHotelPairs(options.hotels, options.region);
  const siteUrls = splitList(options.siteUrls);
  const isGlobal = pairs.length === 0 && siteUrls.length === 0;

  if (options.enable && options.disable) {
    throw new Error('Specify either --enable or --disable, not both.');
  }
  if (!options.enable && !options.disable) {
    throw new Error('Specify either --enable or --disable.');
  }

  const enabled = !!options.enable;
  const action = enabled ? 'ENABLE' : 'DISABLE';
  const mode = options.execute
    ? 'EXECUTE (changes WILL be committed)'
    : 'DRY RUN (no changes committed)';

  console.log('============================================================');
  console.log(' Feature toggle update');
  console.log('============================================================');
  console.log(` Mode            : ${mode}`);
  if (isGlobal) {
    console.log(` Scope           : GLOBAL (enabled_globally on features table)`);
  } else {
    if (pairs.length)
      console.log(` snt_hotel_id(s) : ${pairs.map(p => `${p.sntHotelId}:${p.region}`).join(', ')}`);
    if (siteUrls.length)
      console.log(` siteUrl(s)      : ${siteUrls.join(', ')}`);
  }
  console.log(` Feature         : ${options.feature}`);
  console.log(` Action          : ${action}`);
  console.log('------------------------------------------------------------');

  // 1) Look up the feature by feature_code
  const featureRows = await sequelize.query(
    `SELECT id, name, enabled_globally FROM features WHERE feature_code = :featureCode LIMIT 1`,
    { replacements: { featureCode: options.feature }, type: QueryTypes.SELECT, transaction },
  );

  if (!featureRows.length) {
    throw new Error(
      `Feature not found: "${options.feature}". Check the feature_code in the features table.`,
    );
  }

  const feature = featureRows[0];
  const featureId = Number(feature.id);

  // 2a) Global mode — update enabled_globally on the features row
  if (isGlobal) {
    console.log(`\nFeature: "${feature.name}" (id ${featureId})`);
    console.log(`  Current enabled_globally : ${feature.enabled_globally}`);
    console.log(`  New enabled_globally     : ${enabled}`);

    await sequelize.query(
      `UPDATE features SET enabled_globally = :enabled, "updatedAt" = now()
         WHERE feature_code = :featureCode`,
      {
        replacements: { enabled, featureCode: options.feature },
        type: QueryTypes.UPDATE,
        transaction,
      },
    );

    console.log(`\n✅ Feature "${feature.name}" enabled_globally set to ${enabled}.`);
    return;
  }

  // 2b) Per-hotel mode — resolve identifiers → internal hotels.id
  const resolved = await resolveHotels({ pairs, siteUrls }, sequelize, transaction);
  const hotelIds = resolved.map(r => r.hotelId);

  // 3) Get snt_hotel_id + region for each resolved hotel from hotels_settings
  const settingsRows = await sequelize.query(
    `SELECT hotel_id,
      MAX(CASE WHEN attribute_code = 'snt_hotel_id' THEN attribute_value END) AS snt_hotel_id,
      MAX(CASE WHEN attribute_code = 'region'       THEN attribute_value END) AS region
     FROM hotels_settings
     WHERE hotel_id IN (:hotelIds) AND attribute_code IN ('snt_hotel_id', 'region')
     GROUP BY hotel_id`,
    { replacements: { hotelIds }, type: QueryTypes.SELECT, transaction },
  );

  console.log(`\nFeature: "${feature.name}" (id ${featureId})`);
  console.log('Hotels to update:');

  // 4) Upsert into hotel_feature_toggles for each hotel
  for (const row of settingsRows) {
    await sequelize.query(
      `INSERT INTO hotel_feature_toggles (snt_hotel_id, region, feature_id, enabled, created_at, updated_at)
         VALUES (:sntHotelId, :region, :featureId, :enabled, now(), now())
       ON CONFLICT (snt_hotel_id, region, feature_id) DO UPDATE
         SET enabled = :enabled, updated_at = now()`,
      {
        replacements: {
          sntHotelId: Number(row.snt_hotel_id),
          region: row.region,
          featureId,
          enabled,
        },
        type: QueryTypes.INSERT,
        transaction,
      },
    );
    console.log(
      `  • hotel_id #${row.hotel_id} (snt_hotel_id=${row.snt_hotel_id}, region=${row.region}) → ${enabled ? 'ENABLED' : 'DISABLED'}`,
    );
  }

  console.log(
    `\n✅ Feature "${feature.name}" ${enabled ? 'enabled' : 'disabled'} for ${settingsRows.length} hotel(s).`,
  );
}

function register(program) {
  program
    .command('feature-toggle')
    .description(
      'Enable or disable a feature flag.\n' +
        'Global mode  : omit --hotels/--siteUrls → sets enabled_globally on the features table.\n' +
        'Per-hotel mode: provide --hotels or --siteUrls → upserts into hotel_feature_toggles.\n' +
        'Defaults to DRY RUN — pass --execute to commit.',
    )
    .option(
      '--hotels <ids>',
      'Comma-separated snt_hotel_id:region pairs (e.g. 740:us,822:eu). ' +
        'Omit :region per token if using --region as fallback.',
    )
    .option('--siteUrls <urls>', 'Comma-separated IBE site URLs')
    .option('--region <region>', 'Default region fallback for tokens without their own :region')
    .requiredOption('--feature <code>', 'feature_code to toggle (from features table)')
    .option('--enable', 'Enable the feature')
    .option('--disable', 'Disable the feature')
    .option('--execute', 'Commit changes to the database (default: dry run, rolls back)')
    .action(wrapTask(run));
}

module.exports = { register, run };
