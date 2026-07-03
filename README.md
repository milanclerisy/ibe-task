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

## Available Tasks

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

### Examples

```bash
# Execute — commits DB changes and clears Redis token cache
npm run task -- chain-migrate \
  --ibeHotelIds=691,822 \
  --targetChainName="Dev Hotel" \
  --targetClientId="420ae0a1..." \
  --targetClientSecret="8eca04c7..." \
  --execute
```
---

## update-hotel-name

Updates three fields on `hotels` in a single statement. **Exactly one hotel must resolve** — updating multiple hotels to the same name is not allowed.

```bash
npm run task -- update-hotel-name \
  --ibeHotelId=691 \
  --newName="Grand Hyatt" \
  --execute
```
---

## update-site-url

A hotel has **two** `hotels_settings` rows for `attribute_code = 'siteurl'` — one `http://` and one `https://`, sharing the same domain (e.g. `https://xyzu.ibe.stayntouch.com` and `http://xyzu.ibe.stayntouch.com`). This task re-points both rows to the new domain in one go, inserting whichever protocol variant doesn't exist yet.

`--newUrl` accepts any of these forms — the protocol (if given) is ignored; only the domain matters:

```
https://newurl.ibe.stayntouch.com/
https://newurl.ibe.stayntouch.com
http://newurl.ibe.stayntouch.com
newurl.ibe.stayntouch.com
```

The domain must end with this deployment's configured IBE suffix — anything else is rejected. Set `SITE_URL_SUFFIX` in `.env` to `.ibe.stayntouch.com` (prod) or `.ibe.dev-nova.stayntouch.com` (dev); defaults to the prod suffix if unset.

```bash
npm run task -- update-site-url \
  --ibeHotelId=691 \
  --newUrl=newurl.ibe.stayntouch.com \
  --execute
```
---

## feature-toggle

Enables or disables a feature flag. Supports two modes:

**Global mode** — omit all hotel identifiers. Sets `enabled_globally` on the `features` table, which applies the flag to every hotel.

**Per-hotel mode** — provide `--ibeHotelIds`. Upserts into `hotel_feature_toggles` for the specified hotels only.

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
  --ibeHotelIds=691,822 \
  --feature=disable_translations_api \
  --enable \
  --execute
```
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
