'use strict';
const { expect } = require('chai');
const sinon = require('sinon');
const { resolveHotels } = require('../../lib/resolve-hotels');

describe('resolveHotels', () => {
  let sequelize, transaction;

  beforeEach(() => {
    transaction = {};
    sequelize = { query: sinon.stub() };
  });

  afterEach(() => sinon.restore());

  it('resolves a direct ibeHotelId to internal hotels.id', async () => {
    sequelize.query.resolves([{ id: 691 }]);
    const result = await resolveHotels(
      { ibeHotelIds: [691] },
      sequelize,
      transaction,
    );
    expect(result).to.deep.equal([{ hotelId: 691, label: 'ibeHotelId=691' }]);
  });

  it('throws if ibeHotelId does not exist in hotels', async () => {
    sequelize.query.resolves([]);
    let thrown;
    try {
      await resolveHotels(
        { ibeHotelIds: [999] },
        sequelize,
        transaction,
      );
    } catch (e) { thrown = e; }
    expect(thrown).to.exist;
    expect(thrown.message).to.match(/No hotel found for ibeHotelId=999/);
  });

  it('throws if ibeHotelId hotel is suspended (status != active)', async () => {
    // AND status = 'active' in the query means suspended hotels return no rows
    sequelize.query.resolves([]);
    let thrown;
    try {
      await resolveHotels(
        { ibeHotelIds: [691] },
        sequelize,
        transaction,
      );
    } catch (e) { thrown = e; }
    expect(thrown).to.exist;
    expect(thrown.message).to.match(/No hotel found for ibeHotelId=691/);
  });

  it('de-dupes when the same hotel id is given more than once', async () => {
    sequelize.query.resolves([{ id: 42 }]);
    const result = await resolveHotels(
      { ibeHotelIds: [42, 42] },
      sequelize,
      transaction,
    );
    expect(result).to.have.lengthOf(1);
    expect(result[0].hotelId).to.equal(42);
  });

  it('resolves multiple hotels from an ibeHotelIds list', async () => {
    sequelize.query
      .onFirstCall().resolves([{ id: 10 }])
      .onSecondCall().resolves([{ id: 20 }]);
    const result = await resolveHotels(
      { ibeHotelIds: [10, 20] },
      sequelize,
      transaction,
    );
    expect(result).to.deep.equal([
      { hotelId: 10, label: 'ibeHotelId=10' },
      { hotelId: 20, label: 'ibeHotelId=20' },
    ]);
  });
});
