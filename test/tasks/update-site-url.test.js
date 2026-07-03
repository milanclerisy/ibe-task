'use strict';
const { expect } = require('chai');
const sinon = require('sinon');
const { run } = require('../../tasks/update-site-url');

describe('update-site-url: run()', () => {
  let sequelize, transaction;

  const BASE_OPTIONS = {
    ibeHotelId: 1,
    newUrl: 'https://new.ibe.stayntouch.com',
    execute: false,
  };

  beforeEach(() => {
    transaction = {};
    sequelize = { query: sinon.stub() };
  });

  afterEach(() => sinon.restore());

  // ---------------------------------------------------------------- validation
  it('throws if --ibeHotelId is not provided', async () => {
    let thrown;
    try {
      await run({ newUrl: 'https://new.ibe.stayntouch.com' }, sequelize, transaction);
    } catch (e) { thrown = e; }
    expect(thrown).to.exist;
    expect(thrown.message).to.match(/--ibeHotelId/i);
  });

  it('throws a meaningful error when multiple hotel ids are provided', async () => {
    let thrown;
    try {
      await run(
        { ibeHotelId: '165,95', newUrl: 'https://new.ibe.stayntouch.com' },
        sequelize,
        transaction,
      );
    } catch (e) { thrown = e; }
    expect(thrown).to.exist;
    expect(thrown.message).to.match(/must be a single internal hotels\.id/);
  });

  it('throws if --newUrl has an unrecognized suffix', async () => {
    let thrown;
    try {
      await run({ ibeHotelId: 1, newUrl: 'https://new.example.com' }, sequelize, transaction);
    } catch (e) { thrown = e; }
    expect(thrown).to.exist;
    expect(thrown.message).to.match(/must end with/i);
  });

  // ----------------------------------------------------------------
  // both http and https rows already exist → both get UPDATEd
  it('updates both existing http and https rows with the new domain', async () => {
    sequelize.query.onCall(0).resolves([{ id: 1 }]);                                       // resolveHotels
    sequelize.query.onCall(1).resolves([                                                    // SELECT existing rows
      { id: 10, attribute_value: 'https://old.ibe.stayntouch.com' },
      { id: 11, attribute_value: 'http://old.ibe.stayntouch.com' },
    ]);
    sequelize.query.onCall(2).resolves([null, 1]);                                          // UPDATE http row
    sequelize.query.onCall(3).resolves([null, 1]);                                          // UPDATE https row

    await run({ ...BASE_OPTIONS }, sequelize, transaction);

    const updateCalls = sequelize.query.args.filter(a =>
      /UPDATE hotels_settings SET attribute_value/.test(a[0]),
    );
    expect(updateCalls).to.have.length(2);

    const httpUpdate = updateCalls.find(a => a[1].replacements.id === 11);
    expect(httpUpdate[1].replacements.newValue).to.equal('http://new.ibe.stayntouch.com');

    const httpsUpdate = updateCalls.find(a => a[1].replacements.id === 10);
    expect(httpsUpdate[1].replacements.newValue).to.equal('https://new.ibe.stayntouch.com');

    const insertCalls = sequelize.query.args.filter(a => /INSERT INTO hotels_settings/.test(a[0]));
    expect(insertCalls).to.have.length(0);
  });

  // ----------------------------------------------------------------
  // only https exists → https gets UPDATEd, http gets INSERTed
  it('inserts the missing protocol variant when only one row exists', async () => {
    sequelize.query.onCall(0).resolves([{ id: 1 }]);
    sequelize.query.onCall(1).resolves([{ id: 10, attribute_value: 'https://old.ibe.stayntouch.com' }]);
    sequelize.query.onCall(2).resolves([[{ id: 99 }], 1]);                                  // INSERT http row
    sequelize.query.onCall(3).resolves([null, 1]);                                          // UPDATE https row

    await run({ ...BASE_OPTIONS }, sequelize, transaction);

    const insertCall = sequelize.query.args.find(a => /INSERT INTO hotels_settings/.test(a[0]));
    expect(insertCall).to.exist;
    expect(insertCall[1].replacements.newValue).to.equal('http://new.ibe.stayntouch.com');

    const updateCall = sequelize.query.args.find(a => /UPDATE hotels_settings SET attribute_value/.test(a[0]));
    expect(updateCall).to.exist;
    expect(updateCall[1].replacements.newValue).to.equal('https://new.ibe.stayntouch.com');
  });

  // ----------------------------------------------------------------
  // no rows exist → both get INSERTed
  it('inserts both http and https rows when none exist', async () => {
    sequelize.query.onCall(0).resolves([{ id: 1 }]);
    sequelize.query.onCall(1).resolves([]);
    sequelize.query.onCall(2).resolves([[{ id: 98 }], 1]);
    sequelize.query.onCall(3).resolves([[{ id: 99 }], 1]);

    await run({ ...BASE_OPTIONS }, sequelize, transaction);

    const insertCalls = sequelize.query.args.filter(a => /INSERT INTO hotels_settings/.test(a[0]));
    expect(insertCalls).to.have.length(2);
    const values = insertCalls.map(a => a[1].replacements.newValue);
    expect(values).to.include('http://new.ibe.stayntouch.com');
    expect(values).to.include('https://new.ibe.stayntouch.com');
  });

  // ----------------------------------------------------------------
  // INSERTs must satisfy the real schema's NOT NULL columns
  it('includes setting_type and created_date on INSERT', async () => {
    sequelize.query.onCall(0).resolves([{ id: 1 }]);
    sequelize.query.onCall(1).resolves([]);
    sequelize.query.onCall(2).resolves([[{ id: 98 }], 1]);
    sequelize.query.onCall(3).resolves([[{ id: 99 }], 1]);

    await run({ ...BASE_OPTIONS }, sequelize, transaction);

    const insertCalls = sequelize.query.args.filter(a => /INSERT INTO hotels_settings/.test(a[0]));
    for (const call of insertCalls) {
      expect(call[0]).to.match(/setting_type/);
      expect(call[0]).to.match(/created_date/);
      expect(call[0]).to.match(/'general'/);
    }
  });

  // ----------------------------------------------------------------
  // legacy rows with no http://https:// prefix get repaired in place, not
  // left behind while new rows are inserted alongside them
  it('repairs rows with no protocol prefix instead of inserting new ones', async () => {
    sequelize.query.onCall(0).resolves([{ id: 1 }]);
    sequelize.query.onCall(1).resolves([                                                    // SELECT — duplicate bare rows
      { id: 20, attribute_value: 'old.ibe.stayntouch.com' },
      { id: 21, attribute_value: 'old.ibe.stayntouch.com' },
    ]);
    sequelize.query.onCall(2).resolves([null, 1]);
    sequelize.query.onCall(3).resolves([null, 1]);

    await run({ ...BASE_OPTIONS }, sequelize, transaction);

    const insertCalls = sequelize.query.args.filter(a => /INSERT INTO hotels_settings/.test(a[0]));
    expect(insertCalls).to.have.length(0);

    const updateCalls = sequelize.query.args.filter(a =>
      /UPDATE hotels_settings SET attribute_value/.test(a[0]),
    );
    expect(updateCalls).to.have.length(2);
    expect(updateCalls.find(a => a[1].replacements.id === 20)[1].replacements.newValue)
      .to.equal('http://new.ibe.stayntouch.com');
    expect(updateCalls.find(a => a[1].replacements.id === 21)[1].replacements.newValue)
      .to.equal('https://new.ibe.stayntouch.com');
  });

  // ----------------------------------------------------------------
  // extra/duplicate rows beyond the one http + one https needed are left alone
  it('leaves extra duplicate rows untouched', async () => {
    sequelize.query.onCall(0).resolves([{ id: 1 }]);
    sequelize.query.onCall(1).resolves([                                                    // SELECT — extra http dup
      { id: 30, attribute_value: 'http://old.ibe.stayntouch.com' },
      { id: 31, attribute_value: 'https://old.ibe.stayntouch.com' },
      { id: 32, attribute_value: 'http://old.ibe.stayntouch.com' },
    ]);
    sequelize.query.onCall(2).resolves([null, 1]);
    sequelize.query.onCall(3).resolves([null, 1]);

    await run({ ...BASE_OPTIONS }, sequelize, transaction);

    const writeCalls = sequelize.query.args.filter(a =>
      /UPDATE hotels_settings SET attribute_value|INSERT INTO hotels_settings/.test(a[0]),
    );
    expect(writeCalls).to.have.length(2);
    const touchedIds = writeCalls.map(a => a[1].replacements.id).filter(Boolean);
    expect(touchedIds).to.not.include(32);
  });

  // ----------------------------------------------------------------
  // accepts --newUrl in all supported input formats
  for (const [label, input] of [
    ['https:// with trailing slash', 'https://new.ibe.stayntouch.com/'],
    ['http://', 'http://new.ibe.stayntouch.com'],
    ['bare domain', 'new.ibe.stayntouch.com'],
  ]) {
    it(`accepts --newUrl as ${label}`, async () => {
      sequelize.query.onCall(0).resolves([{ id: 1 }]);
      sequelize.query.onCall(1).resolves([]);
      sequelize.query.onCall(2).resolves([[{ id: 98 }], 1]);
      sequelize.query.onCall(3).resolves([[{ id: 99 }], 1]);

      await run({ ibeHotelId: 1, newUrl: input, execute: false }, sequelize, transaction);

      const insertCalls = sequelize.query.args.filter(a => /INSERT INTO hotels_settings/.test(a[0]));
      const values = insertCalls.map(a => a[1].replacements.newValue);
      expect(values).to.include('https://new.ibe.stayntouch.com');
      expect(values).to.include('http://new.ibe.stayntouch.com');
    });
  }

  // ----------------------------------------------------------------
  // resolves hotel by --ibeHotelId
  it('resolves hotel by --ibeHotelId', async () => {
    sequelize.query.onCall(0).resolves([{ id: 691 }]);
    sequelize.query.onCall(1).resolves([]);
    sequelize.query.onCall(2).resolves([[{ id: 98 }], 1]);
    sequelize.query.onCall(3).resolves([[{ id: 99 }], 1]);

    await run(
      { ibeHotelId: 691, newUrl: 'https://new.ibe.stayntouch.com', execute: false },
      sequelize,
      transaction,
    );

    const insertCalls = sequelize.query.args.filter(a => /INSERT INTO hotels_settings/.test(a[0]));
    expect(insertCalls.every(a => a[1].replacements.hotelId === 691)).to.be.true;
  });
});
