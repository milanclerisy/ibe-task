'use strict';
const { expect } = require('chai');
const { splitList, parseSingleHotelId } = require('../../lib/args');

describe('splitList', () => {
  it('splits comma-separated values into trimmed array', () => {
    expect(splitList('691, 822')).to.deep.equal(['691', '822']);
  });

  it('filters empty strings from double commas', () => {
    expect(splitList('691,,822')).to.deep.equal(['691', '822']);
  });

  it('returns empty array for undefined', () => {
    expect(splitList(undefined)).to.deep.equal([]);
  });

  it('returns single-element array for one value', () => {
    expect(splitList('691')).to.deep.equal(['691']);
  });
});

describe('parseSingleHotelId', () => {
  it('returns null for undefined', () => {
    expect(parseSingleHotelId(undefined)).to.equal(null);
  });

  it('returns null for an empty string', () => {
    expect(parseSingleHotelId('')).to.equal(null);
  });

  it('parses a single numeric id', () => {
    expect(parseSingleHotelId('691')).to.equal(691);
  });

  it('parses a numeric id given as a number', () => {
    expect(parseSingleHotelId(691)).to.equal(691);
  });

  it('throws a clear error for a comma-separated list', () => {
    expect(() => parseSingleHotelId('165,95')).to.throw(/must be a single internal hotels\.id/);
  });

  it('throws a clear error for non-numeric input', () => {
    expect(() => parseSingleHotelId('abc')).to.throw(/must be a single internal hotels\.id/);
  });
});
