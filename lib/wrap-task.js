'use strict';

const { createPostgresDb, createMysqlDb } = require('./db');

function wrapTask(fn, { databases = ['postgres'] } = {}, _factories) {
  const factories = _factories || { createPostgresDb, createMysqlDb };

  return async (options) => {
    const connections = {};
    if (databases.includes('postgres')) connections.postgres = factories.createPostgresDb();
    if (databases.includes('mysql'))    connections.mysql    = factories.createMysqlDb();

    const primaryDb = connections.postgres || connections.mysql;
    const db = databases.length === 1 ? primaryDb : connections;
    const t = await primaryDb.transaction();

    try {
      const postCommit = await fn(options, db, t);
      if (options.execute) {
        await t.commit();
        console.log('\n💾 COMMITTED. Changes applied.');
        if (typeof postCommit === 'function') await postCommit();
      } else {
        await t.rollback();
        console.log('\n🧪 DRY RUN complete — rolled back. Pass --execute to apply.');
      }
    } catch (err) {
      await t.rollback();
      console.error(`\n❌ Task aborted (rolled back): ${err.message}`);
      process.exitCode = 1;
    } finally {
      for (const conn of Object.values(connections)) await conn.close();
    }
  };
}

module.exports = { wrapTask };
