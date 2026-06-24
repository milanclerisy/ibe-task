'use strict';
const { expect } = require('chai');
const sinon = require('sinon');
const { run } = require('../../tasks/chain-migrate');

describe('chain-migrate: run()', () => {
  let sequelize, transaction;

  const BASE_OPTIONS = {
    hotels: '740:us',
    targetChainName: 'New Chain',
    targetClientId: 'client-abc',
    targetClientSecret: 'secret-xyz',
    execute: false,
  };

  beforeEach(() => {
    transaction = {};
    sequelize = { query: sinon.stub() };
  });

  afterEach(() => sinon.restore());

  // ---------------------------------------------------------------- validation
  it('throws if neither --hotels nor --siteUrls is provided', async () => {
    let thrown;
    try {
      await run(
        { targetChainName: 'X', targetClientId: 'y', targetClientSecret: 'z' },
        sequelize,
        transaction,
      );
    } catch (e) { thrown = e; }
    expect(thrown).to.exist;
    expect(thrown.message).to.match(/--hotels.*--siteUrls/is);
  });

  // ----------------------------------------------------------------
  // Scenario B1/B2: target chain is new → INSERT new credentials row
  // Query order: resolveHotels → hotels → existing target (none) →
  //              INSERT → COUNT source → is_active=false → UPDATE hotels FK
  it('(B1/B2) inserts new credentials row when target client_id does not exist', async () => {
    sequelize.query.onCall(0).resolves([{ hotel_id: 1 }]);                                 // resolveHotels
    sequelize.query.onCall(1).resolves([{                                                   // SELECT hotels
      id: 1, hotel_name: 'Test Hotel', hotel_code: 'TST', snt_hotel_group_credential_id: 10,
    }]);
    sequelize.query.onCall(2).resolves([]);                                                 // existing target → none
    sequelize.query.onCall(3).resolves([[{ id: 99 }], 1]);                                 // INSERT RETURNING
    sequelize.query.onCall(4).resolves([{ total: 1 }]);                                    // COUNT source chain
    sequelize.query.onCall(5).resolves([null, 1]);                                         // UPDATE is_active=false
    sequelize.query.onCall(6).resolves([null, 1]);                                         // UPDATE hotels FK

    await run({ ...BASE_OPTIONS }, sequelize, transaction);

    const queries = sequelize.query.args.map(a => a[0]);
    expect(queries.some(q => /INSERT INTO snt_hotel_group_credentials/.test(q))).to.be.true;
    expect(queries.some(q => /UPDATE snt_hotel_group_credentials SET is_active = false/.test(q))).to.be.true;
    expect(queries.some(q => /UPDATE hotels SET snt_hotel_group_credential_id/.test(q))).to.be.true;
  });

  // ----------------------------------------------------------------
  // Scenario A1/A2: target already exists → reuse, no INSERT
  // Query order: resolveHotels → hotels → existing target (found) →
  //              COUNT source → is_active=false → UPDATE hotels FK
  it('(A1/A2) reuses existing credentials row and skips INSERT', async () => {
    sequelize.query.onCall(0).resolves([{ hotel_id: 1 }]);
    sequelize.query.onCall(1).resolves([{
      id: 1, hotel_name: 'Test Hotel', hotel_code: 'TST', snt_hotel_group_credential_id: 10,
    }]);
    sequelize.query.onCall(2).resolves([{ id: 20, chain_name: 'Existing Chain' }]);       // existing target found
    sequelize.query.onCall(3).resolves([{ total: 1 }]);                                    // COUNT source chain
    sequelize.query.onCall(4).resolves([null, 1]);                                         // UPDATE is_active=false
    sequelize.query.onCall(5).resolves([null, 1]);                                         // UPDATE hotels FK

    await run({ ...BASE_OPTIONS }, sequelize, transaction);

    const queries = sequelize.query.args.map(a => a[0]);
    expect(queries.some(q => /INSERT INTO snt_hotel_group_credentials/.test(q))).to.be.false;
    expect(queries.some(q => /UPDATE snt_hotel_group_credentials SET is_active = false/.test(q))).to.be.true;
    expect(queries.some(q => /UPDATE hotels SET snt_hotel_group_credential_id/.test(q))).to.be.true;
  });

  // ----------------------------------------------------------------
  // Idempotency: hotel already on target → no UPDATE, no is_active change
  // toMove is empty → sourceCredIds is empty → no source chain queries at all
  it('skips UPDATE and is_active change for hotels already on target credentials', async () => {
    sequelize.query.onCall(0).resolves([{ hotel_id: 1 }]);
    sequelize.query.onCall(1).resolves([{
      id: 1, hotel_name: 'Test Hotel', hotel_code: 'TST', snt_hotel_group_credential_id: 20,
    }]);
    sequelize.query.onCall(2).resolves([{ id: 20, chain_name: 'New Chain' }]);            // existing target = same as source

    await run({ ...BASE_OPTIONS }, sequelize, transaction);

    const queries = sequelize.query.args.map(a => a[0]);
    expect(queries.some(q => /UPDATE hotels SET snt_hotel_group_credential_id/.test(q))).to.be.false;
    expect(queries.some(q => /UPDATE snt_hotel_group_credentials SET is_active = false/.test(q))).to.be.false;
  });

  // ----------------------------------------------------------------
  // A1/B1: source still has other hotels → is_active stays true (no soft-delete)
  it('(A1/B1) does NOT set is_active=false when source chain still has remaining hotels', async () => {
    sequelize.query.onCall(0).resolves([{ hotel_id: 1 }]);
    sequelize.query.onCall(1).resolves([{
      id: 1, hotel_name: 'Test Hotel', hotel_code: 'TST', snt_hotel_group_credential_id: 10,
    }]);
    sequelize.query.onCall(2).resolves([{ id: 20, chain_name: 'Existing Chain' }]);
    sequelize.query.onCall(3).resolves([{ total: 3 }]);                                    // source has 3 hotels, only 1 moving → 2 remain
    sequelize.query.onCall(4).resolves([null, 1]);                                         // UPDATE hotels FK (no is_active update)

    await run({ ...BASE_OPTIONS }, sequelize, transaction);

    const queries = sequelize.query.args.map(a => a[0]);
    expect(queries.some(q => /UPDATE snt_hotel_group_credentials SET is_active = false/.test(q))).to.be.false;
    expect(queries.some(q => /UPDATE hotels SET snt_hotel_group_credential_id/.test(q))).to.be.true;
  });

  // ----------------------------------------------------------------
  // Scenario C1: bulk migration (multiple hotels, same source chain)
  // Query order: resolveHotels×2 → hotels → existing target (none) →
  //              INSERT → COUNT source → is_active=false → UPDATE hotels FK
  it('(C1) processes multiple hotels and soft-deletes orphaned source chain', async () => {
    sequelize.query.onCall(0).resolves([{ hotel_id: 1 }]);                                 // resolveHotels hotel 1
    sequelize.query.onCall(1).resolves([{ hotel_id: 2 }]);                                 // resolveHotels hotel 2
    sequelize.query.onCall(2).resolves([                                                    // SELECT hotels
      { id: 1, hotel_name: 'Hotel A', hotel_code: 'HA', snt_hotel_group_credential_id: 10 },
      { id: 2, hotel_name: 'Hotel B', hotel_code: 'HB', snt_hotel_group_credential_id: 10 },
    ]);
    sequelize.query.onCall(3).resolves([]);                                                 // existing target → none
    sequelize.query.onCall(4).resolves([[{ id: 99 }], 1]);                                 // INSERT RETURNING
    sequelize.query.onCall(5).resolves([{ total: 2 }]);                                    // COUNT source chain (all 2 moving)
    sequelize.query.onCall(6).resolves([null, 1]);                                         // UPDATE is_active=false
    sequelize.query.onCall(7).resolves([null, 2]);                                         // UPDATE hotels FK (both)

    await run({ ...BASE_OPTIONS, hotels: '740:us,822:eu' }, sequelize, transaction);

    const updateHotelsCall = sequelize.query.args.find(a =>
      /UPDATE hotels SET snt_hotel_group_credential_id/.test(a[0]),
    );
    expect(updateHotelsCall).to.exist;
    expect(updateHotelsCall[1].replacements.ids).to.deep.equal([1, 2]);

    const queries = sequelize.query.args.map(a => a[0]);
    expect(queries.some(q => /UPDATE snt_hotel_group_credentials SET is_active = false/.test(q))).to.be.true;
  });

  // ----------------------------------------------------------------
  // Site URL resolution
  it('resolves hotels by --siteUrls and soft-deletes orphaned source', async () => {
    sequelize.query.onCall(0).resolves([{ hotel_id: 5 }]);
    sequelize.query.onCall(1).resolves([{
      id: 5, hotel_name: 'URL Hotel', hotel_code: 'URL', snt_hotel_group_credential_id: 3,
    }]);
    sequelize.query.onCall(2).resolves([]);
    sequelize.query.onCall(3).resolves([[{ id: 77 }], 1]);
    sequelize.query.onCall(4).resolves([{ total: 1 }]);
    sequelize.query.onCall(5).resolves([null, 1]);                                         // UPDATE is_active=false
    sequelize.query.onCall(6).resolves([null, 1]);                                         // UPDATE hotels FK

    await run(
      {
        siteUrls: 'https://testhotel.ibe.stayntouch.com',
        targetChainName: 'New Chain',
        targetClientId: 'client-abc',
        targetClientSecret: 'secret-xyz',
        execute: false,
      },
      sequelize,
      transaction,
    );

    const queries = sequelize.query.args.map(a => a[0]);
    expect(queries.some(q => /UPDATE hotels SET snt_hotel_group_credential_id/.test(q))).to.be.true;
    expect(queries.some(q => /UPDATE snt_hotel_group_credentials SET is_active = false/.test(q))).to.be.true;
  });

  // ---------------------------------------------------------------- Redis post-commit callback
  it('returns a post-commit function when hotels are moved (for Redis eviction)', async () => {
    sequelize.query.onCall(0).resolves([{ hotel_id: 1 }]);
    sequelize.query.onCall(1).resolves([{
      id: 1, hotel_name: 'Test Hotel', hotel_code: 'TST', snt_hotel_group_credential_id: 10,
    }]);
    sequelize.query.onCall(2).resolves([]);
    sequelize.query.onCall(3).resolves([[{ id: 99 }], 1]);
    sequelize.query.onCall(4).resolves([{ total: 1 }]);
    sequelize.query.onCall(5).resolves([null, 1]);
    sequelize.query.onCall(6).resolves([null, 1]);
    // siteUrl lookup for Redis eviction
    sequelize.query.onCall(7).resolves([{ attribute_value: 'https://swan.ibe.dev-nova.stayntouch.com' }]);

    const postCommit = await run({ ...BASE_OPTIONS }, sequelize, transaction);

    expect(typeof postCommit).to.equal('function');
    const siteUrlQuery = sequelize.query.args.find(a => /attribute_code = 'siteurl'/.test(a[0]));
    expect(siteUrlQuery).to.exist;
    expect(siteUrlQuery[1].replacements.hotelIds).to.deep.equal([1]);
    // exact key — no wildcard wrapping
    const queries = sequelize.query.args.map(a => a[0]);
    expect(queries.some(q => /attribute_code = 'siteurl'/.test(q))).to.be.true;
  });

  it('returns undefined (no Redis cleanup) when no hotels are actually moved', async () => {
    // idempotency: hotel already on target credential
    sequelize.query.onCall(0).resolves([{ hotel_id: 1 }]);
    sequelize.query.onCall(1).resolves([{
      id: 1, hotel_name: 'Test Hotel', hotel_code: 'TST', snt_hotel_group_credential_id: 20,
    }]);
    sequelize.query.onCall(2).resolves([{ id: 20, chain_name: 'New Chain' }]);

    const postCommit = await run({ ...BASE_OPTIONS }, sequelize, transaction);

    expect(postCommit).to.be.undefined;
  });
});
