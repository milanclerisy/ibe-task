'use strict';

const { createClient } = require('redis');

/**
 * Delete exact Redis keys using UNLINK (non-blocking) with DEL as fallback.
 * Keys are the hotel domain strings stored by rover-connect.service.ts
 * updatePropertyAccessToken — e.g. "swan.ibe.dev-nova.stayntouch.com".
 *
 * @param {string[]} keys - exact Redis keys to delete
 */
async function clearRedisByKeys(keys) {
  const client = createClient({
    socket: {
      host: process.env.REDIS_HOST || '127.0.0.1',
      port: process.env.REDIS_PORT || '6379',
    },
  });

  await client.connect().catch(err => {
    console.error('Redis connect error:', err.message || err);
  });

  console.log(JSON.stringify({
    redisHost: process.env.REDIS_HOST || '127.0.0.1',
    redisPort: process.env.REDIS_PORT || '6379',
  }));

  let totalDeleted = 0;

  try {
    for (const key of keys) {
      try {
        const removed = typeof client.unlink === 'function'
          ? await client.unlink(key)
          : await client.del(key);
        const count = typeof removed === 'number' ? removed : (removed ? 1 : 0);
        totalDeleted += count;
        console.log(JSON.stringify({ key, removed: count }));
      } catch (e) {
        console.error(JSON.stringify({ 'error deleting key': e?.message ?? e, key }));
      }
    }
  } finally {
    if (client.isReady) {
      try { await client.disconnect(); } catch (_) {}
    }
  }

  return totalDeleted;
}

module.exports = { clearRedisByKeys };
