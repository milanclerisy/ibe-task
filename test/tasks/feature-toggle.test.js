'use strict';
const { expect } = require('chai');
const sinon = require('sinon');
const { run } = require('../../tasks/feature-toggle');

describe('feature-toggle: run()', () => {
  let sequelize, transaction;

  const BASE_OPTIONS = {
    hotels: '740:us',
    feature: 'some_feature_code',
    enable: true,
    disable: false,
    execute: false,
  };

  beforeEach(() => {
    transaction = {};
    sequelize = { query: sinon.stub() };
  });

  afterEach(() => sinon.restore());

  // ---------------------------------------------------------------- validation
  it('throws if both --enable and --disable are provided', async () => {
    let thrown;
    try {
      await run(
        { hotels: '740:us', feature: 'x', enable: true, disable: true },
        sequelize,
        transaction,
      );
    } catch (e) { thrown = e; }
    expect(thrown).to.exist;
    expect(thrown.message).to.match(/either --enable or --disable/i);
  });

  it('throws if neither --enable nor --disable is provided', async () => {
    let thrown;
    try {
      await run(
        { hotels: '740:us', feature: 'x', enable: false, disable: false },
        sequelize,
        transaction,
      );
    } catch (e) { thrown = e; }
    expect(thrown).to.exist;
    expect(thrown.message).to.match(/either --enable or --disable/i);
  });

  it('throws if feature_code is not found', async () => {
    // feature lookup is now call 0 (before resolveHotels)
    sequelize.query.onCall(0).resolves([]);   // feature lookup → not found

    let thrown;
    try {
      await run({ ...BASE_OPTIONS }, sequelize, transaction);
    } catch (e) { thrown = e; }
    expect(thrown).to.exist;
    expect(thrown.message).to.match(/feature not found/i);
  });

  // ---------------------------------------------------------------- global mode
  it('sets enabled_globally=true on features table when no hotel is provided', async () => {
    sequelize.query.onCall(0).resolves([{ id: 5, name: 'My Feature', enabled_globally: false }]); // feature lookup
    sequelize.query.onCall(1).resolves([null, 1]);                                                   // UPDATE features

    await run(
      { feature: 'some_feature_code', enable: true, disable: false, execute: false },
      sequelize,
      transaction,
    );

    const updateCall = sequelize.query.args.find(a =>
      /UPDATE features SET enabled_globally/.test(a[0]),
    );
    expect(updateCall).to.exist;
    expect(updateCall[1].replacements.enabled).to.equal(true);
    expect(updateCall[1].replacements.featureCode).to.equal('some_feature_code');
    // must NOT touch hotel_feature_toggles
    const upsertCall = sequelize.query.args.find(a =>
      /INSERT INTO hotel_feature_toggles/.test(a[0]),
    );
    expect(upsertCall).to.be.undefined;
  });

  it('sets enabled_globally=false on features table when no hotel is provided', async () => {
    sequelize.query.onCall(0).resolves([{ id: 5, name: 'My Feature', enabled_globally: true }]);
    sequelize.query.onCall(1).resolves([null, 1]);

    await run(
      { feature: 'some_feature_code', enable: false, disable: true, execute: false },
      sequelize,
      transaction,
    );

    const updateCall = sequelize.query.args.find(a =>
      /UPDATE features SET enabled_globally/.test(a[0]),
    );
    expect(updateCall).to.exist;
    expect(updateCall[1].replacements.enabled).to.equal(false);
  });

  it('throws if feature_code is not found in global mode', async () => {
    sequelize.query.onCall(0).resolves([]);   // feature lookup → not found

    let thrown;
    try {
      await run(
        { feature: 'unknown_code', enable: true, disable: false, execute: false },
        sequelize,
        transaction,
      );
    } catch (e) { thrown = e; }
    expect(thrown).to.exist;
    expect(thrown.message).to.match(/feature not found/i);
  });

  // ---------------------------------------------------------------- single hotel
  // Query order: feature lookup → resolveHotels → hotels_settings → UPSERT
  it('enables feature for a single hotel', async () => {
    sequelize.query.onCall(0).resolves([{ id: 5, name: 'My Feature', enabled_globally: false }]); // feature lookup
    sequelize.query.onCall(1).resolves([{ hotel_id: 1 }]);                                          // resolveHotels
    sequelize.query.onCall(2).resolves([{ hotel_id: 1, snt_hotel_id: '740', region: 'us' }]);      // hotels_settings
    sequelize.query.onCall(3).resolves([[null], 1]);                                                  // UPSERT

    await run({ ...BASE_OPTIONS }, sequelize, transaction);

    const upsertCall = sequelize.query.args.find(a =>
      /INSERT INTO hotel_feature_toggles/.test(a[0]),
    );
    expect(upsertCall).to.exist;
    expect(upsertCall[0]).to.match(/ON CONFLICT/);
    expect(upsertCall[1].replacements.enabled).to.equal(true);
    expect(upsertCall[1].replacements.featureId).to.equal(5);
  });

  it('disables feature for a single hotel', async () => {
    sequelize.query.onCall(0).resolves([{ id: 5, name: 'My Feature', enabled_globally: true }]);
    sequelize.query.onCall(1).resolves([{ hotel_id: 1 }]);
    sequelize.query.onCall(2).resolves([{ hotel_id: 1, snt_hotel_id: '740', region: 'us' }]);
    sequelize.query.onCall(3).resolves([[null], 1]);

    await run({ ...BASE_OPTIONS, enable: false, disable: true }, sequelize, transaction);

    const upsertCall = sequelize.query.args.find(a =>
      /INSERT INTO hotel_feature_toggles/.test(a[0]),
    );
    expect(upsertCall).to.exist;
    expect(upsertCall[1].replacements.enabled).to.equal(false);
  });

  // ---------------------------------------------------------------- multiple hotels
  // Query order: feature lookup → resolveHotels×2 → hotels_settings → UPSERT×2
  it('processes multiple hotels with separate upserts', async () => {
    sequelize.query.onCall(0).resolves([{ id: 5, name: 'My Feature', enabled_globally: false }]); // feature lookup
    sequelize.query.onCall(1).resolves([{ hotel_id: 1 }]);                                          // resolveHotels hotel 1
    sequelize.query.onCall(2).resolves([{ hotel_id: 2 }]);                                          // resolveHotels hotel 2
    sequelize.query.onCall(3).resolves([                                                              // hotels_settings both
      { hotel_id: 1, snt_hotel_id: '740', region: 'us' },
      { hotel_id: 2, snt_hotel_id: '822', region: 'eu' },
    ]);
    sequelize.query.onCall(4).resolves([[null], 1]);                                                  // UPSERT hotel 1
    sequelize.query.onCall(5).resolves([[null], 1]);                                                  // UPSERT hotel 2

    await run({ ...BASE_OPTIONS, hotels: '740:us,822:eu' }, sequelize, transaction);

    const upsertCalls = sequelize.query.args.filter(a =>
      /INSERT INTO hotel_feature_toggles/.test(a[0]),
    );
    expect(upsertCalls).to.have.length(2);
  });

  // ---------------------------------------------------------------- siteUrl resolution
  // Query order: feature lookup → resolveHotels → hotels_settings → UPSERT
  it('resolves hotels by --siteUrls and upserts', async () => {
    sequelize.query.onCall(0).resolves([{ id: 7, name: 'Some Feature', enabled_globally: false }]); // feature lookup
    sequelize.query.onCall(1).resolves([{ hotel_id: 5 }]);                                            // resolveHotels via siteUrl
    sequelize.query.onCall(2).resolves([{ hotel_id: 5, snt_hotel_id: '999', region: 'us' }]);        // hotels_settings
    sequelize.query.onCall(3).resolves([[null], 1]);                                                    // UPSERT

    await run(
      {
        siteUrls: 'https://hotel.ibe.stayntouch.com',
        feature: 'some_code',
        enable: true,
        disable: false,
        execute: false,
      },
      sequelize,
      transaction,
    );

    const upsertCall = sequelize.query.args.find(a =>
      /INSERT INTO hotel_feature_toggles/.test(a[0]),
    );
    expect(upsertCall).to.exist;
  });
});
