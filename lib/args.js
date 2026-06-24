'use strict';

function splitList(value) {
  return String(value || '')
    .split(',')
    .map(s => s.trim())
    .filter(Boolean);
}

function parseHotelPairs(raw, defaultRegion) {
  const pairs = [];
  const missingRegion = [];
  for (const token of splitList(raw)) {
    const [sntHotelId, regionPart] = token.split(':').map(s => s.trim());
    const region = regionPart || defaultRegion;
    if (!region) {
      missingRegion.push(sntHotelId);
      continue;
    }
    pairs.push({ sntHotelId, region });
  }
  if (missingRegion.length) {
    throw new Error(
      `No region for snt_hotel_id(s): ${missingRegion.join(', ')}. ` +
        `Use "<id>:<region>" per hotel (e.g. 740:us,822:eu) or pass a shared --region.`,
    );
  }
  return pairs;
}

module.exports = { splitList, parseHotelPairs };
