'use strict';
const { expect } = require('chai');
const sinon = require('sinon');
const { run } = require('../../tasks/update-hotel-name');

describe('update-hotel-name: run()', () => {
  let sequelize, transaction;

  const BASE_OPTIONS = {
    ibeHotelId: 1,
    newName: 'Grand Hotel',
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
      await run({ newName: 'Grand Hotel' }, sequelize, transaction);
    } catch (e) { thrown = e; }
    expect(thrown).to.exist;
    expect(thrown.message).to.match(/--ibeHotelId/i);
  });

  it('throws a meaningful error when multiple hotel ids are provided', async () => {
    let thrown;
    try {
      await run({ ibeHotelId: '165,95', newName: 'Grand Hotel' }, sequelize, transaction);
    } catch (e) { thrown = e; }
    expect(thrown).to.exist;
    expect(thrown.message).to.match(/must be a single internal hotels\.id/);
  });

  // ----------------------------------------------------------------
  // Single hotel by --ibeHotelId
  it('updates hotel_name, hotel_title, and hotel_code for a single hotel', async () => {
    sequelize.query.onCall(0).resolves([{ id: 1 }]);
    sequelize.query.onCall(1).resolves([{ id: 1, hotel_name: 'Old Name', hotel_title: 'Old Title', hotel_code: 'OldCode' }]);
    sequelize.query.onCall(2).resolves([null, 1]);

    await run({ ...BASE_OPTIONS }, sequelize, transaction);

    const updateCall = sequelize.query.args.find(a =>
      /UPDATE hotels SET hotel_name/.test(a[0]),
    );
    expect(updateCall).to.exist;
    expect(updateCall[0]).to.match(/hotel_title\s*=\s*:newName/);
    expect(updateCall[0]).to.match(/hotel_code\s*=\s*:hotelCode/);
    expect(updateCall[1].replacements.newName).to.equal('Grand Hotel');
    expect(updateCall[1].replacements.hotelCode).to.equal('GrandHotel');
    expect(updateCall[1].replacements.hotelIds).to.deep.equal([1]);
  });

  // ----------------------------------------------------------------
  // PascalCase conversion
  it('converts newName to PascalCase for hotel_code', async () => {
    sequelize.query.onCall(0).resolves([{ id: 1 }]);
    sequelize.query.onCall(1).resolves([{ id: 1, hotel_name: 'Old', hotel_title: 'Old', hotel_code: 'Old' }]);
    sequelize.query.onCall(2).resolves([null, 1]);

    await run({ ...BASE_OPTIONS, newName: 'the grand hyatt & spa' }, sequelize, transaction);

    const updateCall = sequelize.query.args.find(a => /UPDATE hotels/.test(a[0]));
    expect(updateCall[1].replacements.hotelCode).to.equal('TheGrandHyattSpa');
  });
});
