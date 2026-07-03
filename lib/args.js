'use strict';

function splitList(value) {
  return String(value || '')
    .split(',')
    .map(s => s.trim())
    .filter(Boolean);
}

// For single-hotel tasks: --ibeHotelId must be exactly one integer, not a list.
// A bare Number(value) on "165,95" silently yields NaN, which then gets
// interpolated into raw SQL as the identifier "nan" — reject it up front instead.
function parseSingleHotelId(value) {
  if (value === undefined || value === null || value === '') return null;

  const id = Number(value);
  if (!Number.isInteger(id)) {
    throw new Error(
      `--ibeHotelId must be a single internal hotels.id (integer); got "${value}". ` +
        'This task updates exactly one hotel — run it once per hotel id.',
    );
  }
  return id;
}

module.exports = { splitList, parseSingleHotelId };
