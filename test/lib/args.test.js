'use strict';
const { expect } = require('chai');
const { splitList, parseHotelPairs, normalizeRegion } = require('../../lib/args');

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

describe('normalizeRegion', () => {
  it('maps NOVA → us (case-insensitive)', () => {
    expect(normalizeRegion('NOVA')).to.equal('us');
    expect(normalizeRegion('nova')).to.equal('us');
    expect(normalizeRegion('Nova')).to.equal('us');
  });

  it('maps EU → eu (case-insensitive)', () => {
    expect(normalizeRegion('EU')).to.equal('eu');
    expect(normalizeRegion('eu')).to.equal('eu');
  });

  it('maps US → li (case-insensitive)', () => {
    expect(normalizeRegion('US')).to.equal('li');
    expect(normalizeRegion('us')).to.equal('li');
  });

  it('passes through internal code li unchanged', () => {
    expect(normalizeRegion('li')).to.equal('li');
  });

  it('throws for unknown region values', () => {
    expect(() => normalizeRegion('xx')).to.throw(/Unknown region/);
    expect(() => normalizeRegion('LITE')).to.throw(/Unknown region/);
  });
});

describe('parseHotelPairs', () => {
  it('parses id:region tokens using friendly names', () => {
    expect(parseHotelPairs('740:NOVA,822:EU')).to.deep.equal([
      { sntHotelId: '740', region: 'us' },
      { sntHotelId: '822', region: 'eu' },
    ]);
  });

  it('parses id:region tokens using internal codes', () => {
    expect(parseHotelPairs('740:li,822:eu')).to.deep.equal([
      { sntHotelId: '740', region: 'li' },
      { sntHotelId: '822', region: 'eu' },
    ]);
  });

  it('falls back to defaultRegion for tokens without own region', () => {
    expect(parseHotelPairs('740,822', 'NOVA')).to.deep.equal([
      { sntHotelId: '740', region: 'us' },
      { sntHotelId: '822', region: 'us' },
    ]);
  });

  it('allows mixing explicit region with defaultRegion fallback', () => {
    expect(parseHotelPairs('740:EU,822', 'NOVA')).to.deep.equal([
      { sntHotelId: '740', region: 'eu' },
      { sntHotelId: '822', region: 'us' },
    ]);
  });

  it('accepts friendly region names (NOVA, EU, US) and maps to internal codes', () => {
    expect(parseHotelPairs('740:NOVA,822:EU,910:US')).to.deep.equal([
      { sntHotelId: '740', region: 'us' },
      { sntHotelId: '822', region: 'eu' },
      { sntHotelId: '910', region: 'li' },
    ]);
  });

  it('accepts friendly names case-insensitively', () => {
    expect(parseHotelPairs('740:nova,822:us')).to.deep.equal([
      { sntHotelId: '740', region: 'us' },
      { sntHotelId: '822', region: 'li' },
    ]);
  });

  it('accepts friendly name as defaultRegion', () => {
    expect(parseHotelPairs('740,822', 'NOVA')).to.deep.equal([
      { sntHotelId: '740', region: 'us' },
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
