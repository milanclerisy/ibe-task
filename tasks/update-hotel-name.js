'use strict';

const { QueryTypes } = require('sequelize');
const { resolveHotels } = require('../lib/resolve-hotels');
const { parseSingleHotelId } = require('../lib/args');
const { wrapTask } = require('../lib/wrap-task');

function toPascalCase(str) {
  return String(str)
    .split(/[\s\W_]+/)
    .filter(Boolean)
    .map(w => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase())
    .join('');
}

async function run(options, sequelize, transaction) {
  const ibeHotelId = parseSingleHotelId(options.ibeHotelId);
  const ibeHotelIds = ibeHotelId !== null ? [ibeHotelId] : [];

  if (ibeHotelIds.length === 0) {
    throw new Error(
      'Identify the hotel:\n' +
        '  --ibeHotelId=<hotels.id>   e.g. --ibeHotelId=691',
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
  console.log(` ibeHotelId      : ${ibeHotelIds.join(', ')}`);
  console.log(` New name        : ${newName}`);
  console.log(` New title       : ${newName}`);
  console.log(` New code        : ${hotelCode}`);
  console.log('------------------------------------------------------------');

  // 1) Resolve identifier → internal hotels.id
  const resolved = await resolveHotels({ ibeHotelIds }, sequelize, transaction);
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
    .requiredOption('--ibeHotelId <id>', 'Internal hotels.id')
    .requiredOption('--newName <name>', 'New hotel_name to set')
    .option('--execute', 'Commit changes to the database (default: dry run, rolls back)')
    .action(wrapTask(run));
}

module.exports = { register, run };
