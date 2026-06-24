'use strict';

const { QueryTypes } = require('sequelize');
const { resolveHotels } = require('../lib/resolve-hotels');
const { splitList, parseHotelPairs } = require('../lib/args');
const { wrapTask } = require('../lib/wrap-task');

async function run(options, sequelize, transaction) {
  const pairs = parseHotelPairs(options.hotel, options.region);
  const siteUrls = splitList(options.siteUrl);
  const ibeHotelIds = options.ibeHotelId ? [Number(options.ibeHotelId)] : [];

  if (pairs.length === 0 && siteUrls.length === 0 && ibeHotelIds.length === 0) {
    throw new Error(
      'Identify the hotel:\n' +
        '  (A) --hotel=<id:region>        e.g. --hotel=740:us\n' +
        '      (or --hotel=740 --region=us)\n' +
        '  (B) --siteUrl=<IBE URL>        e.g. --siteUrl=https://a.ibe.stayntouch.com\n' +
        '  (C) --ibeHotelId=<hotels.id>   e.g. --ibeHotelId=691',
    );
  }

  const { newUrl } = options;
  const mode = options.execute
    ? 'EXECUTE (changes WILL be committed)'
    : 'DRY RUN (no changes committed)';

  // 1) Resolve identifiers → internal hotels.id
  const resolved = await resolveHotels({ pairs, siteUrls, ibeHotelIds }, sequelize, transaction);

  if (resolved.length !== 1) {
    throw new Error(`update-site-url expects exactly one hotel; got ${resolved.length}.`);
  }

  const { hotelId, label } = resolved[0];

  console.log('============================================================');
  console.log(' IBE site URL update');
  console.log('============================================================');
  console.log(` Mode    : ${mode}`);
  console.log(` Hotel   : #${hotelId} [${label}]`);
  console.log(` New URL : ${newUrl}`);
  console.log('------------------------------------------------------------');

  // 2) SELECT existing siteurl row
  const existing = await sequelize.query(
    `SELECT attribute_value FROM hotels_settings WHERE hotel_id = :hotelId AND attribute_code = 'siteurl' LIMIT 1`,
    { replacements: { hotelId }, type: QueryTypes.SELECT, transaction },
  );

  if (existing.length) {
    console.log(`  Current URL : ${existing[0].attribute_value}`);

    await sequelize.query(
      `UPDATE hotels_settings SET attribute_value = :newUrl
         WHERE hotel_id = :hotelId AND attribute_code = 'siteurl'`,
      {
        replacements: { newUrl, hotelId },
        type: QueryTypes.UPDATE,
        transaction,
      },
    );
    console.log(`✅ Updated siteurl for hotel #${hotelId}.`);
  } else {
    console.log('  No existing siteurl row — inserting.');

    await sequelize.query(
      `INSERT INTO hotels_settings (hotel_id, attribute_code, attribute_value)
         VALUES (:hotelId, 'siteurl', :newUrl)`,
      {
        replacements: { hotelId, newUrl },
        type: QueryTypes.INSERT,
        transaction,
      },
    );
    console.log(`✅ Inserted siteurl for hotel #${hotelId}.`);
  }
}

function register(program) {
  program
    .command('update-site-url')
    .description(
      'Update the IBE site URL (hotels_settings siteurl) for exactly one hotel.\n' +
        'Defaults to DRY RUN — pass --execute to commit.',
    )
    .option(
      '--hotel <id>',
      'Single snt_hotel_id:region pair (e.g. 740:us). ' +
        'Omit :region if using --region as fallback.',
    )
    .option('--siteUrl <url>', 'Current IBE site URL (used to identify the hotel)')
    .option('--region <region>', 'Default region fallback for tokens without their own :region')
    .option('--ibeHotelId <id>', 'Internal hotels.id — use when snt_hotel_id/region is ambiguous')
    .requiredOption('--newUrl <url>', 'New IBE site URL to set')
    .option('--execute', 'Commit changes to the database (default: dry run, rolls back)')
    .action(wrapTask(run));
}

module.exports = { register, run };
