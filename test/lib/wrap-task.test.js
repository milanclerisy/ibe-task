'use strict';
const { expect } = require('chai');
const sinon = require('sinon');
const { wrapTask } = require('../../lib/wrap-task');

describe('wrapTask', () => {
  let mockTransaction, mockDb, factories;

  beforeEach(() => {
    mockTransaction = {
      commit: sinon.stub().resolves(),
      rollback: sinon.stub().resolves(),
    };
    mockDb = {
      transaction: sinon.stub().resolves(mockTransaction),
      close: sinon.stub().resolves(),
    };
    factories = {
      createPostgresDb: sinon.stub().returns(mockDb),
      createMysqlDb: sinon.stub().returns(mockDb),
    };
  });

  afterEach(() => {
    sinon.restore();
    process.exitCode = 0;
  });

  it('calls fn with options, db, and transaction', async () => {
    const fn = sinon.stub().resolves();
    await wrapTask(fn, {}, factories)({ execute: false });
    sinon.assert.calledOnce(fn);
    sinon.assert.calledWith(fn, { execute: false }, mockDb, mockTransaction);
  });

  it('rolls back and does NOT commit on dry run (no --execute)', async () => {
    const fn = sinon.stub().resolves();
    await wrapTask(fn, {}, factories)({ execute: false });
    sinon.assert.calledOnce(mockTransaction.rollback);
    sinon.assert.notCalled(mockTransaction.commit);
  });

  it('commits and does NOT roll back when --execute is passed', async () => {
    const fn = sinon.stub().resolves();
    await wrapTask(fn, {}, factories)({ execute: true });
    sinon.assert.calledOnce(mockTransaction.commit);
    sinon.assert.notCalled(mockTransaction.rollback);
  });

  it('rolls back and sets process.exitCode = 1 when fn throws', async () => {
    const fn = sinon.stub().rejects(new Error('query failed'));
    await wrapTask(fn, {}, factories)({ execute: true });
    sinon.assert.calledOnce(mockTransaction.rollback);
    sinon.assert.notCalled(mockTransaction.commit);
    expect(process.exitCode).to.equal(1);
  });

  it('always closes the DB connection, even on error', async () => {
    const fn = sinon.stub().rejects(new Error('boom'));
    await wrapTask(fn, {}, factories)({ execute: false });
    sinon.assert.calledOnce(mockDb.close);
  });

  it('opens both postgres and mysql connections when databases includes both', async () => {
    const fn = sinon.stub().resolves();
    await wrapTask(fn, { databases: ['postgres', 'mysql'] }, factories)({ execute: false });
    sinon.assert.calledOnce(factories.createPostgresDb);
    sinon.assert.calledOnce(factories.createMysqlDb);
  });

  it('passes connections object to fn when databases has multiple entries', async () => {
    const fn = sinon.stub().resolves();
    await wrapTask(fn, { databases: ['postgres', 'mysql'] }, factories)({ execute: false });
    const dbArg = fn.firstCall.args[1];
    expect(dbArg).to.have.keys(['postgres', 'mysql']);
  });

  // ---------------------------------------------------------------- post-commit callback
  it('calls post-commit callback returned by fn after a successful commit', async () => {
    const postCommit = sinon.stub().resolves();
    const fn = sinon.stub().resolves(postCommit);
    await wrapTask(fn, {}, factories)({ execute: true });
    sinon.assert.calledOnce(mockTransaction.commit);
    sinon.assert.calledOnce(postCommit);
  });

  it('does NOT call post-commit callback on dry run', async () => {
    const postCommit = sinon.stub().resolves();
    const fn = sinon.stub().resolves(postCommit);
    await wrapTask(fn, {}, factories)({ execute: false });
    sinon.assert.calledOnce(mockTransaction.rollback);
    sinon.assert.notCalled(postCommit);
  });

  it('does NOT call post-commit callback when fn throws', async () => {
    const postCommit = sinon.stub().resolves();
    const fn = sinon.stub().rejects(new Error('fail'));
    await wrapTask(fn, {}, factories)({ execute: true });
    sinon.assert.notCalled(postCommit);
  });
});
