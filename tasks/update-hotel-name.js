'use strict';

const { QueryTypes } = require('sequelize');
const { resolveHotels } = require('../lib/resolve-hotels');
const { splitList, parseHotelPairs } = require('../lib/args');
const { wrapTask } = require('../lib/wrap-task');

function toPascalCase(str) {
  return String(str)
    .split(/[\s\W_]+/)
    .filter(Boolean)
    .map(w => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase())
    .join('');
}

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

  const { newName } = options;
  const hotelCode = toPascalCase(newName);
  const mode = options.execute
    ? 'EXECUTE (changes WILL be committed)'
    : 'DRY RUN (no changes committed)';

  console.log('============================================================');
  console.log(' Hotel name update');
  console.log('============================================================');
  console.log(` Mode            : ${mode}`);
  if (pairs.length)
    console.log(` snt_hotel_id : ${pairs.map(p => `${p.sntHotelId}:${p.region}`).join(', ')}`);
  if (siteUrls.length)
    console.log(` siteUrl      : ${siteUrls.join(', ')}`);
  console.log(` New name        : ${newName}`);
  console.log(` New title       : ${newName}`);
  console.log(` New code        : ${hotelCode}`);
  console.log('------------------------------------------------------------');

  // 1) Resolve identifiers → internal hotels.id
  const resolved = await resolveHotels({ pairs, siteUrls, ibeHotelIds }, sequelize, transaction);

  if (resolved.length !== 1) {
    throw new Error(`update-hotel-name expects exactly one hotel; got ${resolved.length}.`);
  }

  const hotelIds = resolved.map(r => r.hotelId);

  // 2) SELECT current values for logging
  const hotels = await sequelize.query(
    `SELECT id, hotel_name, hotel_title, hotel_code FROM hotels WHERE id IN (:hotelIds)`,
    { replacements: { hotelIds }, type: QueryTypes.SELECT, transaction },
  );

  console.log('');
  for (const h of hotels) {
    console.log(`  • #${h.id}`);
    console.log(`      hotel_name  : "${h.hotel_name}" → "${newName}"`);
    console.log(`      hotel_title : "${h.hotel_title}" → "${newName}"`);
    console.log(`      hotel_code  : "${h.hotel_code}" → "${hotelCode}"`);
  }

  // 3) UPDATE hotel_name, hotel_title, and hotel_code in one statement
  const [, rowCount] = await sequelize.query(
    `UPDATE hotels SET hotel_name = :newName, hotel_title = :newName, hotel_code = :hotelCode
       WHERE id IN (:hotelIds)`,
    {
      replacements: { newName, hotelCode, hotelIds },
      type: QueryTypes.UPDATE,
      transaction,
    },
  );

  console.log(`\n✅ Updated hotel_name, hotel_title, hotel_code for ${rowCount} hotel(s).`);
}

function register(program) {
  program
    .command('update-hotel-name')
    .description(
      'Update hotel_name, hotel_title (same value), and hotel_code (PascalCase of name) for a single hotel.\n' +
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
    .requiredOption('--newName <name>', 'New hotel_name to set')
    .option('--execute', 'Commit changes to the database (default: dry run, rolls back)')
    .action(wrapTask(run));
}

module.exports = { register, run };
