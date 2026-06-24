'use strict';

const REGION_ALIASES = {
  nova: 'us',  // NOVA environment
  eu:   'eu',  // EU environment
  us:   'li',  // US environment
  // internal codes pass through unchanged
  li:   'li',
};

function normalizeRegion(raw) {
  if (!raw) return raw;
  const mapped = REGION_ALIASES[raw.toLowerCase()];
  if (!mapped) throw new Error(
    `Unknown region "${raw}". Valid values: NOVA, EU, US (or internal codes: us, eu, li).`,
  );
  return mapped;
}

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
    pairs.push({ sntHotelId, region: normalizeRegion(region) });
  }
  if (missingRegion.length) {
    throw new Error(
      `No region for snt_hotel_id(s): ${missingRegion.join(', ')}. ` +
        `Use "<id>:<region>" per hotel (e.g. 740:NOVA,822:EU) or pass a shared --region.`,
    );
  }
  return pairs;
}

module.exports = { splitList, parseHotelPairs, normalizeRegion };
