'use strict';
const { expect } = require('chai');
const { splitList, parseHotelPairs } = require('../../lib/args');

describe('splitList', () => {
  it('splits comma-separated values into trimmed array', () => {
    expect(splitList('740:us, 822:eu')).to.deep.equal(['740:us', '822:eu']);
  });

  it('filters empty strings from double commas', () => {
    expect(splitList('740:us,,822:eu')).to.deep.equal(['740:us', '822:eu']);
  });

  it('returns empty array for undefined', () => {
    expect(splitList(undefined)).to.deep.equal([]);
  });

  it('returns single-element array for one value', () => {
    expect(splitList('740:us')).to.deep.equal(['740:us']);
  });
});

describe('parseHotelPairs', () => {
  it('parses id:region tokens', () => {
    expect(parseHotelPairs('740:us,822:eu')).to.deep.equal([
      { sntHotelId: '740', region: 'us' },
      { sntHotelId: '822', region: 'eu' },
    ]);
  });

  it('falls back to defaultRegion for tokens without own region', () => {
    expect(parseHotelPairs('740,822', 'us')).to.deep.equal([
      { sntHotelId: '740', region: 'us' },
      { sntHotelId: '822', region: 'us' },
    ]);
  });

  it('allows mixing explicit region with defaultRegion fallback', () => {
    expect(parseHotelPairs('740:eu,822', 'us')).to.deep.equal([
      { sntHotelId: '740', region: 'eu' },
      { sntHotelId: '822', region: 'us' },
    ]);
  });

  it('throws if a token has no region and no defaultRegion', () => {
    expect(() => parseHotelPairs('740,822')).to.throw(/No region for snt_hotel_id/);
  });

  it('returns empty array for undefined input', () => {
    expect(parseHotelPairs(undefined, 'us')).to.deep.equal([]);
  });
});
