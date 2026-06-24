'use strict';
const { expect } = require('chai');
const sinon = require('sinon');
const { run } = require('../../tasks/update-site-url');

describe('update-site-url: run()', () => {
  let sequelize, transaction;

  const BASE_OPTIONS = {
    hotel: '740:us',
    newUrl: 'https://new.ibe.stayntouch.com',
    execute: false,
  };

  beforeEach(() => {
    transaction = {};
    sequelize = { query: sinon.stub() };
  });

  afterEach(() => sinon.restore());

  // ---------------------------------------------------------------- validation
  it('throws if neither --hotel, --siteUrl, nor --ibeHotelId is provided', async () => {
    let thrown;
    try {
      await run({ newUrl: 'https://new.ibe.stayntouch.com' }, sequelize, transaction);
    } catch (e) { thrown = e; }
    expect(thrown).to.exist;
    expect(thrown.message).to.match(/--ibeHotelId/i);
  });

  // ----------------------------------------------------------------
  // throws when more than one hotel is resolved
  it('throws if more than one hotel is resolved', async () => {
    sequelize.query.onCall(0).resolves([{ hotel_id: 1 }]);   // resolveHotels hotel 1
    sequelize.query.onCall(1).resolves([{ hotel_id: 2 }]);   // resolveHotels hotel 2

    let thrown;
    try {
      await run({ ...BASE_OPTIONS, hotel: '740:us,822:eu' }, sequelize, transaction);
    } catch (e) { thrown = e; }
    expect(thrown).to.exist;
    expect(thrown.message).to.match(/exactly one hotel/i);
  });

  // ----------------------------------------------------------------
  // updates an existing siteurl row
  it('updates existing siteurl setting', async () => {
    sequelize.query.onCall(0).resolves([{ hotel_id: 1 }]);                                        // resolveHotels
    sequelize.query.onCall(1).resolves([{ attribute_value: 'https://old.ibe.stayntouch.com' }]);  // SELECT existing
    sequelize.query.onCall(2).resolves([null, 1]);                                                 // UPDATE

    await run({ ...BASE_OPTIONS }, sequelize, transaction);

    const updateCall = sequelize.query.args.find(a =>
      /UPDATE hotels_settings SET attribute_value/.test(a[0]),
    );
    expect(updateCall).to.exist;
    expect(updateCall[1].replacements.newUrl).to.equal('https://new.ibe.stayntouch.com');
    expect(updateCall[1].replacements.hotelId).to.equal(1);
  });

  // ----------------------------------------------------------------
  // inserts when no existing row is found
  it('inserts siteurl when no existing row found', async () => {
    sequelize.query.onCall(0).resolves([{ hotel_id: 1 }]);   // resolveHotels
    sequelize.query.onCall(1).resolves([]);                   // SELECT existing → none
    sequelize.query.onCall(2).resolves([[{ id: 99 }], 1]);   // INSERT

    await run({ ...BASE_OPTIONS }, sequelize, transaction);

    const queries = sequelize.query.args.map(a => a[0]);
    expect(queries.some(q => /INSERT INTO hotels_settings/.test(q))).to.be.true;
  });

  // ----------------------------------------------------------------
  // resolves hotel by --ibeHotelId
  it('resolves hotel by --ibeHotelId and updates siteurl', async () => {
    sequelize.query.onCall(0).resolves([{ id: 691 }]);                                              // resolveHotels (ibeHotelId method)
    sequelize.query.onCall(1).resolves([{ attribute_value: 'https://old.ibe.stayntouch.com' }]);   // SELECT existing
    sequelize.query.onCall(2).resolves([null, 1]);                                                   // UPDATE

    await run(
      { ibeHotelId: 691, newUrl: 'https://new.ibe.stayntouch.com', execute: false },
      sequelize,
      transaction,
    );

    const updateCall = sequelize.query.args.find(a =>
      /UPDATE hotels_settings SET attribute_value/.test(a[0]),
    );
    expect(updateCall).to.exist;
    expect(updateCall[1].replacements.hotelId).to.equal(691);
    expect(updateCall[1].replacements.newUrl).to.equal('https://new.ibe.stayntouch.com');
  });

  // ----------------------------------------------------------------
  // resolves hotel by --siteUrls
  it('resolves hotel by --siteUrls and updates siteurl', async () => {
    sequelize.query.onCall(0).resolves([{ hotel_id: 7 }]);                                        // resolveHotels (siteUrl method)
    sequelize.query.onCall(1).resolves([{ attribute_value: 'https://old.ibe.stayntouch.com' }]);  // SELECT existing
    sequelize.query.onCall(2).resolves([null, 1]);                                                 // UPDATE

    await run(
      {
        siteUrl: 'https://old.ibe.stayntouch.com',
        newUrl: 'https://new.ibe.stayntouch.com',
        execute: false,
      },
      sequelize,
      transaction,
    );

    const updateCall = sequelize.query.args.find(a =>
      /UPDATE hotels_settings SET attribute_value/.test(a[0]),
    );
    expect(updateCall).to.exist;
    expect(updateCall[1].replacements.hotelId).to.equal(7);
  });
});
