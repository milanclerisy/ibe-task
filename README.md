# ibe-task

IBE operational task runner — CLI for self-service hotel database operations that previously required hand-crafted SQL and DevOps execution.

---

## Setup

```bash
cp .env.example .env
# Fill in DB_* and REDIS_* credentials
npm install
```

---

## Regions

All tasks that take a region accept both the friendly name and the internal code interchangeably (case-insensitive):

| Friendly name | Internal code |
|---|---|
| `NOVA` | `us` |
| `EU` | `eu` |
| `US` | `li` |

Examples: `740:NOVA`, `822:EU`, `910:US` — or equivalently `740:us`, `822:eu`, `910:li`.

---

## Available Tasks

| Command | Purpose |
|---|---|
| `chain-migrate` | Move one or more hotels from one chain to another |
| `update-hotel-name` | Update the display name for a hotel |
| `update-site-url` | Update the IBE site URL for a hotel |
| `feature-toggle` | Enable or disable a feature flag globally or per-hotel |

```bash
# List all tasks
npm run task -- --help

# Per-task help
npm run task -- chain-migrate --help
npm run task -- update-hotel-name --help
npm run task -- update-site-url --help
npm run task -- feature-toggle --help
```

---

## chain-migrate

Moves one or more hotels from a source chain to a target chain. Append-only: inserts new credentials (or reuses by `client_id`) and re-points the hotel FK. Defaults to **dry run** — pass `--execute` to commit.

### Options

| Option | Required | Description |
|---|---|---|
| `--hotels <ids>` | one of A or B | Comma-separated `snt_hotel_id:region` pairs e.g. `740:NOVA,822:EU` |
| `--siteUrls <urls>` | one of A or B | Comma-separated IBE site URLs |
| `--region <region>` | no | Default region fallback when `:region` is omitted per token (e.g. `NOVA`) |
| `--targetChainName` | yes | Target chain name |
| `--targetClientId` | yes | Target chain OAuth client ID |
| `--targetClientSecret` | yes | Target chain OAuth client secret |
| `--execute` | no | Commit changes (default: dry run, rolls back) |

### Examples

```bash
# Dry run — inspect what would change, nothing committed
npm run task -- chain-migrate \
  --hotels=740:NOVA,822:NOVA \
  --targetChainName="Dev Hotel" \
  --targetClientId="420ae0a1..." \
  --targetClientSecret="8eca04c7..."

# Execute — commits DB changes and clears Redis token cache
npm run task -- chain-migrate \
  --hotels=740:NOVA,822:NOVA \
  --targetChainName="Dev Hotel" \
  --targetClientId="420ae0a1..." \
  --targetClientSecret="8eca04c7..." \
  --execute

# Identify hotels by IBE site URL instead of snt_hotel_id
npm run task -- chain-migrate \
  --siteUrls=https://a.ibe.stayntouch.com,https://b.ibe.stayntouch.com \
  --targetChainName="New Chain" \
  --targetClientId="xxxx" \
  --targetClientSecret="yyyy" \
  --execute

# All hotels share the same region — use --region as fallback
npm run task -- chain-migrate \
  --hotels=740,822 \
  --region=US \
  --targetChainName="New Chain" \
  --targetClientId="xxxx" \
  --targetClientSecret="yyyy" \
  --execute
```

### Step-by-step execution

The following traces exactly what happens when this command runs:

```bash
npm run task -- chain-migrate \
  --hotels=740:NOVA,822:NOVA \
  --targetChainName="Dev Hotel" \
  --targetClientId="420ae0a1..." \
  --targetClientSecret="8eca04c7..." \
  --execute
```

**Step 1 — npm resolves the script**

`npm run task` maps to `node index.js` (defined in `package.json`). The `--` separator passes everything after it as CLI arguments to the Node process.

**Step 2 — Commander parses the command**

`index.js` registers all task commands and calls `program.parseAsync(process.argv)`. Commander matches `chain-migrate` and parses the flags into an options object:

```js
{
  hotels: '740:NOVA,822:NOVA',
  targetChainName: 'Dev Hotel',
  targetClientId: '420ae0a1...',
  targetClientSecret: '8eca04c7...',
  execute: true
}
```

**Step 3 — `wrapTask` opens a DB transaction**

The commander action is `wrapTask(run)`. Before calling `run()`, `wrapTask`:
- Creates a Sequelize connection using `DB_*` env vars
- Opens a PostgreSQL transaction (`BEGIN`)
- Calls `run(options, sequelize, transaction)`

**Step 4 — `run()` prints the header**

```
============================================================
 Chain migration (append-only: INSERT/reuse + re-point FK)
============================================================
 Mode            : EXECUTE (changes WILL be committed)
 snt_hotel_id(s) : 740:us, 822:us
 Target chain    : Dev Hotel
 Target clientId : 420ae0a1...
------------------------------------------------------------
```

**Step 5 — resolve hotel identifiers → internal `hotels.id`**

`parseHotelPairs` splits `'740:NOVA,822:NOVA'` into two `{ sntHotelId, region }` pairs. `normalizeRegion` maps `NOVA` → `us` before the DB query. For each pair, `resolveHotels` queries `hotels_settings` to find the matching internal `hotels.id`. Only hotels with `status = 'active'` are returned — suspended hotels are excluded and produce a "No hotel found" error.

```sql
SELECT s.hotel_id FROM hotels_settings s
  JOIN hotels_settings r ON r.hotel_id = s.hotel_id
    AND lower(r.attribute_value) = 'us'
  JOIN hotels h ON h.id = s.hotel_id AND h.status = 'active'
  WHERE s.attribute_code = 'snt_hotel_id' AND s.attribute_value = '740'
-- → hotel_id = 5

-- (repeated for 822:us → hotel_id = 12)
```

> **Duplicate data:** If a `snt_hotel_id/region` pair matches multiple hotels (data integrity issue), a warning is printed and all matched hotels are included — they will all be migrated together. Use `--ibeHotelId` on `update-hotel-name` / `update-site-url` to target a specific hotel from a duplicate set.

**Step 6 — fetch hotel rows and print them**

```sql
SELECT id, hotel_name, hotel_code, snt_hotel_group_credential_id
  FROM hotels WHERE id IN (5, 12)
```

```
Hotels to migrate:
  • #5 "Swan Hotel" (SWAN) [snt_hotel_id=740, region=us] — current credential id: 3
  • #12 "Nova Hotel" (NOVA) [snt_hotel_id=822, region=us] — current credential id: 3
```

**Step 7 — check if target chain credentials already exist (idempotency)**

```sql
SELECT id, chain_name FROM snt_hotel_group_credentials
  WHERE client_id = '420ae0a1...' LIMIT 1
```

- **Row found** → reuses the existing `id`, prints `⚠️  Credentials row already exists — Skipping INSERT`.
- **Row not found** → inserts a new row:

```sql
INSERT INTO snt_hotel_group_credentials
  (chain_name, client_id, client_secret, token, "token-expires-in", created_date, modified_date)
VALUES ('Dev Hotel', '420ae0a1...', '8eca04c7...', NULL, 0, now(), now())
RETURNING id
```

`token` is stored as `NULL` with `token-expires-in = 0` so IBE fetches a fresh token from RoverConnect on first use.

```
✅ Inserted new credentials row → id 99 ("Dev Hotel").
```

**Step 8 — determine which hotels actually need moving**

`toMove` = hotels whose `snt_hotel_group_credential_id` ≠ `targetCredId`. Hotels already on the target are skipped (idempotent).

**Step 9 — soft-delete orphaned source chain (if applicable)**

For each source chain that hotels are leaving:

```sql
SELECT COUNT(*)::int AS total FROM hotels
  WHERE snt_hotel_group_credential_id = 3
```

If `remaining = total - movingCount` drops to 0, the source chain is marked inactive:

```sql
UPDATE snt_hotel_group_credentials SET is_active = false WHERE id = 3
```

```
Source chain credential id 3: 2 hotel(s) total, 2 moving, 0 would remain.
  ℹ️  Source credential id 3 has 0 hotels left — marked inactive (is_active = false).
```

If other hotels still use the source chain, it remains active.

**Step 10 — re-point hotel FKs to new chain**

```sql
UPDATE hotels SET snt_hotel_group_credential_id = 99
  WHERE id IN (5, 12)
```

```
✅ Re-pointed 2 hotel(s) to credential id 99.
```

**Step 11 — collect Redis keys for post-commit cleanup**

Queries `hotels_settings` for the `siteurl` of each moved hotel:

```sql
SELECT attribute_value FROM hotels_settings
  WHERE hotel_id IN (5, 12) AND attribute_code = 'siteurl'
-- → ['https://swan.ibe.dev-nova.stayntouch.com', 'https://nova.ibe.dev-nova.stayntouch.com']
```

Strips `https://` to get exact Redis keys:
- `swan.ibe.dev-nova.stayntouch.com`
- `nova.ibe.dev-nova.stayntouch.com`

```
🔑 Will clear Redis keys for: swan.ibe.dev-nova.stayntouch.com, nova.ibe.dev-nova.stayntouch.com (after commit)
```

`run()` returns these keys as a **post-commit callback closure** to `wrapTask`.

**Step 12 — `wrapTask` commits the transaction**

Because `options.execute === true`:

```
💾 COMMITTED. Changes applied.
```

All DB changes (INSERT credentials, UPDATE `is_active`, UPDATE hotel FKs) are now permanent.

**Step 13 — post-commit Redis cleanup**

After the commit, `wrapTask` calls the closure returned by `run()`. This connects to Redis and deletes the exact key for each moved hotel:

```
🔑 Clearing Redis token cache for migrated hotel(s)...
{"key":"swan.ibe.dev-nova.stayntouch.com","removed":1}
{"key":"nova.ibe.dev-nova.stayntouch.com","removed":1}
```

`UNLINK` is used (non-blocking memory reclaim) with `DEL` as fallback.

> **Why clear Redis?** IBE caches the hotel's OAuth token in Redis under its domain key (`rover-connect.service.ts → updatePropertyAccessToken`). After a chain migration the cached token belongs to the old chain and is no longer valid — IBE would throw `VALIDATION_ERROR - Please provide a valid hotel identifier`. Deleting the key forces IBE to fetch a fresh token using the new chain's credentials on the next request.

**Step 14 — cleanup and exit**

DB connections are closed (`finally` block in `wrapTask`). Process exits with code `0`.

> **Dry run behaviour:** Without `--execute`, the transaction is rolled back after Step 11. The post-commit callback is never invoked — Redis is never touched. Safe to run repeatedly before committing.

---

## update-hotel-name

Updates three fields on `hotels` in a single statement. **Exactly one hotel must resolve** — updating multiple hotels to the same name is not allowed.

| Field | Value |
|---|---|
| `hotel_name` | `--newName` as-is |
| `hotel_title` | `--newName` as-is |
| `hotel_code` | `--newName` converted to PascalCase (e.g. `"Grand Hyatt"` → `"GrandHyatt"`) |

```bash
npm run task -- update-hotel-name \
  --hotel=740:NOVA \
  --newName="Grand Hyatt" \
  --execute
```
```bash
npm run task -- update-hotel-name \
  --siteUrl=https://demo.ibe.stayntouch.com \
  --newName="New Hotel name" \
  --execute
```
```bash
# When snt_hotel_id/region is ambiguous (duplicate data), use the internal hotels.id directly
npm run task -- update-hotel-name \
  --ibeHotelId=691 \
  --newName="Grand Hyatt" \
  --execute
```

| Option | Required | Description |
|---|---|---|
| `--hotel <id>` | one of A, B, or C | Single `snt_hotel_id:region` (e.g. `740:NOVA`, `822:EU`, `910:US`) |
| `--siteUrl <url>` | one of A, B, or C | Current IBE site URL (identifies the hotel) |
| `--ibeHotelId <id>` | one of A, B, or C | Internal `hotels.id` — use when `snt_hotel_id/region` is ambiguous |
| `--region <region>` | no | Default region fallback (e.g. `NOVA`) |
| `--newName <name>` | yes | New name — sets `hotel_name`, `hotel_title`, and `hotel_code` (PascalCase) |
| `--execute` | no | Commit changes (default: dry run) |

---

## update-site-url

Updates the IBE site URL (`hotels_settings.attribute_value` where `attribute_code = 'siteurl'`) for a single hotel. Inserts the row if it does not exist yet.

```bash
npm run task -- update-site-url \
  --hotel=740:NOVA \
  --newUrl=https://newurl.ibe.stayntouch.com \
  --execute
```
```bash
# When snt_hotel_id/region is ambiguous (duplicate data), use the internal hotels.id directly
npm run task -- update-site-url \
  --ibeHotelId=691 \
  --newUrl=https://newurl.ibe.stayntouch.com \
  --execute
```

| Option | Required | Description |
|---|---|---|
| `--hotel <id>` | one of A, B, or C | Single `snt_hotel_id:region` (e.g. `740:NOVA`, `822:EU`, `910:US`) |
| `--siteUrl <url>` | one of A, B, or C | Current IBE site URL (identifies the hotel) |
| `--ibeHotelId <id>` | one of A, B, or C | Internal `hotels.id` — use when `snt_hotel_id/region` is ambiguous |
| `--region <region>` | no | Default region fallback (e.g. `NOVA`) |
| `--newUrl <url>` | yes | New IBE site URL |
| `--execute` | no | Commit changes (default: dry run) |

> Exactly one hotel must be resolved — updating multiple hotels to the same URL is not allowed.

---

## feature-toggle

Enables or disables a feature flag. Supports two modes:

**Global mode** — omit all hotel identifiers. Sets `enabled_globally` on the `features` table, which applies the flag to every hotel.

**Per-hotel mode** — provide `--hotels` or `--siteUrls`. Upserts into `hotel_feature_toggles` for the specified hotels only.

```bash
# Global — enable a feature for all hotels
npm run task -- feature-toggle \
  --feature=disable_translations_api \
  --enable \
  --execute

# Global — disable a feature for all hotels
npm run task -- feature-toggle \
  --feature=disable_translations_api \
  --disable \
  --execute

# Per-hotel — enable for specific hotels
npm run task -- feature-toggle \
  --hotels=740:NOVA,822:EU \
  --feature=disable_translations_api \
  --enable \
  --execute

# Per-hotel — disable via site URL
npm run task -- feature-toggle \
  --siteUrls=https://hotel.ibe.stayntouch.com \
  --feature=recaptcha_verification \
  --disable \
  --execute
```

| Option | Required | Description |
|---|---|---|
| `--hotels <ids>` | no | Comma-separated `snt_hotel_id:region` pairs (e.g. `740:NOVA,822:EU`) — triggers per-hotel mode |
| `--siteUrls <urls>` | no | Comma-separated IBE site URLs — triggers per-hotel mode |
| `--region <region>` | no | Default region fallback (e.g. `NOVA`) |
| `--feature <code>` | yes | `feature_code` from the `features` table |
| `--enable` | one of | Enable the feature |
| `--disable` | one of | Disable the feature |
| `--execute` | no | Commit changes (default: dry run) |

> Omitting `--hotels` and `--siteUrls` activates **global mode** — `features.enabled_globally` is updated rather than `hotel_feature_toggles`.

---

## Tests

```bash
npm test
```

---

## Adding a new task

1. Create `tasks/<task-name>.js` exporting `{ register, run }`
2. Add one line to `index.js`: `require('./tasks/<task-name>').register(program);`
3. Write tests in `test/tasks/<task-name>.test.js`
