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

  it('resolves a snt_hotel_id:region pair to internal hotels.id', async () => {
    sequelize.query.resolves([{ hotel_id: 42 }]);
    const result = await resolveHotels(
      { pairs: [{ sntHotelId: '740', region: 'us' }], siteUrls: [] },
      sequelize,
      transaction,
    );
    expect(result).to.deep.equal([{ hotelId: 42, label: 'snt_hotel_id=740, region=us' }]);
  });

  it('resolves a site URL to internal hotels.id', async () => {
    sequelize.query.resolves([{ hotel_id: 55 }]);
    const result = await resolveHotels(
      { pairs: [], siteUrls: ['https://a.ibe.stayntouch.com'] },
      sequelize,
      transaction,
    );
    expect(result).to.deep.equal([
      { hotelId: 55, label: 'siteUrl=https://a.ibe.stayntouch.com' },
    ]);
  });

  it('throws if snt_hotel_id:region matches no hotel', async () => {
    sequelize.query.resolves([]);
    let thrown;
    try {
      await resolveHotels(
        { pairs: [{ sntHotelId: '999', region: 'us' }], siteUrls: [] },
        sequelize,
        transaction,
      );
    } catch (e) { thrown = e; }
    expect(thrown).to.exist;
    expect(thrown.message).to.match(/No hotel found for snt_hotel_id=999/);
  });

  it('throws if snt_hotel_id:region hotel is suspended (status != active)', async () => {
    // The JOIN on hotels.status = 'active' means suspended hotels return no rows
    sequelize.query.resolves([]);
    let thrown;
    try {
      await resolveHotels(
        { pairs: [{ sntHotelId: '6', region: 'li' }], siteUrls: [] },
        sequelize,
        transaction,
      );
    } catch (e) { thrown = e; }
    expect(thrown).to.exist;
    expect(thrown.message).to.match(/No hotel found for snt_hotel_id=6/);
  });

  it('warns and returns all hotels when snt_hotel_id:region matches multiple (duplicate data)', async () => {
    const warnStub = sinon.stub(console, 'warn');
    sequelize.query.resolves([{ hotel_id: 1 }, { hotel_id: 2 }, { hotel_id: 3 }]);
    const result = await resolveHotels(
      { pairs: [{ sntHotelId: '6', region: 'li' }], siteUrls: [] },
      sequelize,
      transaction,
    );
    expect(result).to.have.lengthOf(3);
    expect(result.map(r => r.hotelId)).to.deep.equal([1, 2, 3]);
    expect(result.every(r => r.label === 'snt_hotel_id=6, region=li')).to.be.true;
    expect(warnStub.calledOnce).to.be.true;
    expect(warnStub.firstCall.args[0]).to.match(/Duplicate data.*snt_hotel_id=6.*3 hotels/);
  });

  it('throws if site URL matches no hotel', async () => {
    sequelize.query.resolves([]);
    let thrown;
    try {
      await resolveHotels(
        { pairs: [], siteUrls: ['https://unknown.ibe.stayntouch.com'] },
        sequelize,
        transaction,
      );
    } catch (e) { thrown = e; }
    expect(thrown).to.exist;
    expect(thrown.message).to.match(/No hotel found for siteUrl=/);
  });

  it('throws if site URL hotel is suspended (status != active)', async () => {
    // The JOIN on hotels.status = 'active' means suspended hotels return no rows
    sequelize.query.resolves([]);
    let thrown;
    try {
      await resolveHotels(
        { pairs: [], siteUrls: ['https://suspended.ibe.stayntouch.com'] },
        sequelize,
        transaction,
      );
    } catch (e) { thrown = e; }
    expect(thrown).to.exist;
    expect(thrown.message).to.match(/No hotel found for siteUrl=/);
  });

  it('resolves a direct ibeHotelId to internal hotels.id', async () => {
    sequelize.query.resolves([{ id: 691 }]);
    const result = await resolveHotels(
      { pairs: [], siteUrls: [], ibeHotelIds: [691] },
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
        { pairs: [], siteUrls: [], ibeHotelIds: [999] },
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
        { pairs: [], siteUrls: [], ibeHotelIds: [691] },
        sequelize,
        transaction,
      );
    } catch (e) { thrown = e; }
    expect(thrown).to.exist;
    expect(thrown.message).to.match(/No hotel found for ibeHotelId=691/);
  });

  it('de-dupes when the same hotel is given via both methods', async () => {
    sequelize.query
      .onFirstCall().resolves([{ hotel_id: 42 }])
      .onSecondCall().resolves([{ hotel_id: 42 }]);
    const result = await resolveHotels(
      {
        pairs: [{ sntHotelId: '740', region: 'us' }],
        siteUrls: ['https://a.ibe.stayntouch.com'],
      },
      sequelize,
      transaction,
    );
    expect(result).to.have.lengthOf(1);
    expect(result[0].hotelId).to.equal(42);
  });

  it('resolves multiple hotels from a pair list', async () => {
    sequelize.query
      .onFirstCall().resolves([{ hotel_id: 10 }])
      .onSecondCall().resolves([{ hotel_id: 20 }]);
    const result = await resolveHotels(
      {
        pairs: [
          { sntHotelId: '740', region: 'us' },
          { sntHotelId: '822', region: 'eu' },
        ],
        siteUrls: [],
      },
      sequelize,
      transaction,
    );
    expect(result).to.deep.equal([
      { hotelId: 10, label: 'snt_hotel_id=740, region=us' },
      { hotelId: 20, label: 'snt_hotel_id=822, region=eu' },
    ]);
  });
});
