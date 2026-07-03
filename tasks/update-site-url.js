'use strict';

const { QueryTypes } = require('sequelize');
const { resolveHotels } = require('../lib/resolve-hotels');
const { normalizeSiteUrlDomain } = require('../lib/site-url');
const { parseSingleHotelId } = require('../lib/args');
const { wrapTask } = require('../lib/wrap-task');

const PROTOCOLS = ['http', 'https'];

async function run(options, sequelize, transaction) {
  const ibeHotelId = parseSingleHotelId(options.ibeHotelId);
  const ibeHotelIds = ibeHotelId !== null ? [ibeHotelId] : [];

  if (ibeHotelIds.length === 0) {
    throw new Error(
      'Identify the hotel:\n' +
        '  --ibeHotelId=<hotels.id>   e.g. --ibeHotelId=691',
    );
  }

  const domain = normalizeSiteUrlDomain(options.newUrl);
  const mode = options.execute
    ? 'EXECUTE (changes WILL be committed)'
    : 'DRY RUN (no changes committed)';

  // 1) Resolve identifier → internal hotels.id
  const [{ hotelId, label }] = await resolveHotels({ ibeHotelIds }, sequelize, transaction);

  console.log('============================================================');
  console.log(' IBE site URL update');
  console.log('============================================================');
  console.log(` Mode      : ${mode}`);
  console.log(` Hotel     : #${hotelId} [${label}]`);
  console.log(` New domain: ${domain}`);
  console.log('------------------------------------------------------------');

  // 2) A hotel has one http:// row and one https:// row for attribute_code = 'siteurl'.
  // Fetch both so each can be re-pointed at the new domain independently.
  // Real data isn't always clean: some hotels have rows with no protocol prefix,
  // or duplicate rows for the same protocol — ORDER BY id keeps matching deterministic.
  const existingRows = await sequelize.query(
    `SELECT id, attribute_value FROM hotels_settings
       WHERE hotel_id = :hotelId AND attribute_code = 'siteurl'
       ORDER BY id`,
    { replacements: { hotelId }, type: QueryTypes.SELECT, transaction },
  );

  if (existingRows.length) {
    console.log('  Current URL(s):');
    for (const row of existingRows) console.log(`    ${row.attribute_value}`);
  } else {
    console.log('  No existing siteurl rows — inserting both.');
  }

  // 3) Claim one row per protocol: prefer a row already prefixed with that protocol;
  // otherwise repair a row with no recognizable protocol prefix at all (never a row
  // that's already correctly prefixed for the *other* protocol). Only insert if
  // nothing is left to repair.
  const isPrefixed = row => PROTOCOLS.some(p => new RegExp(`^${p}://`, 'i').test(row.attribute_value));
  const unclaimed = [...existingRows];
  for (const protocol of PROTOCOLS) {
    const newValue = `${protocol}://${domain}`;
    const prefixPattern = new RegExp(`^${protocol}://`, 'i');

    let target = unclaimed.find(row => prefixPattern.test(row.attribute_value));
    if (!target) target = unclaimed.find(row => !isPrefixed(row));

    if (target) {
      unclaimed.splice(unclaimed.indexOf(target), 1);
      await sequelize.query(
        `UPDATE hotels_settings SET attribute_value = :newValue WHERE id = :id`,
        { replacements: { newValue, id: target.id }, type: QueryTypes.UPDATE, transaction },
      );
      console.log(`✅ Updated ${protocol} siteurl for hotel #${hotelId} → ${newValue}`);
    } else {
      await sequelize.query(
        `INSERT INTO hotels_settings
            (hotel_id, attribute_code, attribute_value, setting_type, created_date)
           VALUES (:hotelId, 'siteurl', :newValue, 'general', now())`,
        { replacements: { hotelId, newValue }, type: QueryTypes.INSERT, transaction },
      );
      console.log(`✅ Inserted ${protocol} siteurl for hotel #${hotelId} → ${newValue}`);
    }
  }

  if (unclaimed.length) {
    console.log(
      `\n⚠️  ${unclaimed.length} extra siteurl row(s) left untouched (still hold the old value):`,
    );
    for (const row of unclaimed) console.log(`    id=${row.id} "${row.attribute_value}"`);
  }
}

function register(program) {
  program
    .command('update-site-url')
    .description(
      'Update the IBE site URL (hotels_settings siteurl) for exactly one hotel.\n' +
        'Maintains both the http:// and https:// rows sharing the same domain.\n' +
        'Defaults to DRY RUN — pass --execute to commit.',
    )
    .requiredOption('--ibeHotelId <id>', 'Internal hotels.id')
    .requiredOption(
      '--newUrl <url>',
      "New IBE site URL — https://host.suffix, http://host.suffix, or bare host.suffix",
    )
    .option('--execute', 'Commit changes to the database (default: dry run, rolls back)')
    .action(wrapTask(run));
}

module.exports = { register, run };
