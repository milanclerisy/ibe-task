'use strict';

const { QueryTypes } = require('sequelize');
const { resolveHotels } = require('../lib/resolve-hotels');
const { splitList, parseHotelPairs } = require('../lib/args');
const { wrapTask } = require('../lib/wrap-task');
const { clearRedisByKeys } = require('../lib/redis');

async function run(options, sequelize, transaction) {
  const pairs = parseHotelPairs(options.hotels, options.region);
  const siteUrls = splitList(options.siteUrls);

  if (pairs.length === 0 && siteUrls.length === 0) {
    throw new Error(
      'Identify one or more hotels (methods can be mixed):\n' +
        '  (A) --hotels=<id:region,...>   e.g. --hotels=740:us,822:eu\n' +
        '      (or --hotels=740,822 --region=us when all share one region)\n' +
        '  (B) --siteUrls=<IBE URL,...>   e.g. --siteUrls=https://a.ibe.stayntouch.com',
    );
  }

  const { targetChainName, targetClientId, targetClientSecret } = options;
  const mode = options.execute
    ? 'EXECUTE (changes WILL be committed)'
    : 'DRY RUN (no changes committed)';

  console.log('============================================================');
  console.log(' Chain migration (append-only: INSERT/reuse + re-point FK)');
  console.log('============================================================');
  console.log(` Mode            : ${mode}`);
  if (pairs.length)
    console.log(` snt_hotel_id(s) : ${pairs.map(p => `${p.sntHotelId}:${p.region}`).join(', ')}`);
  if (siteUrls.length)
    console.log(` siteUrl(s)      : ${siteUrls.join(', ')}`);
  console.log(` Target chain    : ${targetChainName}`);
  console.log(` Target clientId : ${targetClientId}`);
  console.log('------------------------------------------------------------');

  // 1) Resolve identifiers → internal hotels.id
  const resolved = await resolveHotels({ pairs, siteUrls }, sequelize, transaction);
  const hotelIds = resolved.map(r => r.hotelId);

  const hotels = await sequelize.query(
    `SELECT id, hotel_name, hotel_code, snt_hotel_group_credential_id
       FROM hotels WHERE id IN (:hotelIds)`,
    { replacements: { hotelIds }, type: QueryTypes.SELECT, transaction },
  );

  const labelById = new Map(resolved.map(r => [r.hotelId, r.label]));
  console.log('\nHotels to migrate:');
  for (const h of hotels) {
    console.log(
      `  • #${h.id} "${h.hotel_name}" (${h.hotel_code}) [${labelById.get(Number(h.id))}]` +
        ` — current credential id: ${h.snt_hotel_group_credential_id}`,
    );
  }

  // 2) Determine targetCredId — check for existing row first (idempotency by client_id)
  const existingTarget = await sequelize.query(
    `SELECT id, chain_name FROM snt_hotel_group_credentials
       WHERE client_id = :clientId LIMIT 1`,
    { replacements: { clientId: targetClientId }, type: QueryTypes.SELECT, transaction },
  );

  let targetCredId;
  if (existingTarget.length) {
    targetCredId = Number(existingTarget[0].id);
    console.log(
      `\n⚠️  Credentials row already exists (id ${targetCredId}, chain "${existingTarget[0].chain_name}").` +
        `\n    Skipping INSERT — hotels will be re-pointed to the existing row (idempotent).`,
    );
  } else {
    // token is NULL with token-expires-in = 0 so IBE fetches a fresh token on first use
    const inserted = await sequelize.query(
      `INSERT INTO snt_hotel_group_credentials
          (chain_name, client_id, client_secret, token, "token-expires-in", created_date, modified_date)
       VALUES
          (:chainName, :clientId, :clientSecret, NULL, 0, now(), now())
       RETURNING id`,
      {
        replacements: {
          chainName: targetChainName,
          clientId: targetClientId,
          clientSecret: targetClientSecret,
        },
        type: QueryTypes.INSERT,
        transaction,
      },
    );
    targetCredId = Number(inserted[0][0].id);
    console.log(`\n✅ Inserted new credentials row → id ${targetCredId} ("${targetChainName}").`);
  }

  // 3) Compute which hotels actually need re-pointing (idempotent — skip already on target)
  const toMove = hotels.filter(h => Number(h.snt_hotel_group_credential_id) !== targetCredId);
  const alreadyOn = hotels.length - toMove.length;
  if (alreadyOn > 0) {
    console.log(
      `\nℹ️  ${alreadyOn} hotel(s) already point at credential id ${targetCredId} — skipped.`,
    );
  }

  // 4) Source chain soft-delete: set is_active = false when a source becomes fully orphaned.
  // Built from toMove (not all hotels) so we never touch a source that equals the target.
  // Credential data (client_id, client_secret, token, chain_name) is never modified.
  const sourceCredIds = [
    ...new Set(toMove.map(h => h.snt_hotel_group_credential_id).filter(Boolean)),
  ];
  for (const srcId of sourceCredIds) {
    const [{ total }] = await sequelize.query(
      `SELECT COUNT(*)::int AS total FROM hotels
         WHERE snt_hotel_group_credential_id = :srcId`,
      { replacements: { srcId }, type: QueryTypes.SELECT, transaction },
    );
    const movingCount = toMove.filter(h => h.snt_hotel_group_credential_id === srcId).length;
    const remaining = total - movingCount;
    console.log(
      `\nSource chain credential id ${srcId}: ${total} hotel(s) total,` +
        ` ${movingCount} moving, ${remaining} would remain.`,
    );
    if (remaining <= 0) {
      await sequelize.query(
        `UPDATE snt_hotel_group_credentials SET is_active = false WHERE id = :srcId`,
        { replacements: { srcId }, type: QueryTypes.UPDATE, transaction },
      );
      console.log(
        `  ℹ️  Source credential id ${srcId} has 0 hotels left — marked inactive (is_active = false).`,
      );
    } else {
      console.log(`  ℹ️  Source credential id ${srcId} still has ${remaining} hotel(s) — remains active.`);
    }
  }

  // 5) Re-point hotel FKs + collect Redis keys for eviction.
  // Both are inside this block so Redis cleanup is structurally impossible
  // unless hotels were actually re-pointed in this run.
  if (toMove.length === 0) return;

  const movedIds = toMove.map(h => Number(h.id));

  const [, rowCount] = await sequelize.query(
    `UPDATE hotels SET snt_hotel_group_credential_id = :credId
       WHERE id IN (:ids)`,
    {
      replacements: { credId: targetCredId, ids: movedIds },
      type: QueryTypes.UPDATE,
      transaction,
    },
  );
  console.log(`\n✅ Re-pointed ${rowCount} hotel(s) to credential id ${targetCredId}.`);

  // 6) Collect siteUrls for Redis eviction after commit.
  // The Redis key per hotel is its domain (origin without https://) cached by
  // rover-connect.service.ts updatePropertyAccessToken. Clearing it forces IBE to
  // fetch a fresh token from the new chain's credentials on the next request.
  const siteUrlRows = (await sequelize.query(
    `SELECT attribute_value FROM hotels_settings
       WHERE hotel_id IN (:hotelIds) AND attribute_code = 'siteurl'`,
    { replacements: { hotelIds: movedIds }, type: QueryTypes.SELECT, transaction },
  )) ?? [];

  const redisKeys = siteUrlRows
    .map(r => String(r.attribute_value || '').replace(/^https?:\/\//, '').replace(/\/+$/, '').trim())
    .filter(Boolean);

  if (!redisKeys.length) return;

  console.log(`\n🔑 Will clear Redis keys for: ${redisKeys.join(', ')} (after commit)`);

  return async () => {
    console.log('\n🔑 Clearing Redis token cache for migrated hotel(s)...');
    await clearRedisByKeys(redisKeys);
  };
}

function register(program) {
  program
    .command('chain-migrate')
    .description(
      'Move one or more hotels to a target chain.\n' +
        'Append-only: inserts new credentials (or reuses by client_id) and re-points hotel FK.\n' +
        'Defaults to DRY RUN — pass --execute to commit.',
    )
    .option(
      '--hotels <ids>',
      'Comma-separated snt_hotel_id:region pairs (e.g. 740:us,822:eu). ' +
        'Omit :region per token if using --region as fallback.',
    )
    .option('--siteUrls <urls>', 'Comma-separated IBE site URLs')
    .option('--region <region>', 'Default region fallback for tokens without their own :region')
    .requiredOption('--targetChainName <name>',     'Target chain name')
    .requiredOption('--targetClientId <id>',         'Target chain OAuth client ID')
    .requiredOption('--targetClientSecret <secret>', 'Target chain OAuth client secret')
    .option('--execute',         'Commit changes to the database (default: dry run, rolls back)')
    .action(wrapTask(run));
}

module.exports = { register, run };
