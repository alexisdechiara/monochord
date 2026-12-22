---
paths:
  - "lib/db/**"
  - "lib/json-kv.ts"
  - "lib/lookup-cache.ts"
  - "lib/persistent-tier.ts"
  - "lib/listen-history*"
  - "lib/settings.ts"
  - "lib/rate-limit.ts"
  - "instrumentation.ts"
---

# Storage: one SQLite file

- Everything persistent lives in **`DATA_DIR/monochord.db`** (SQLite, `better-sqlite3` + Drizzle, WAL). `getDb()` (`lib/db/index.ts`) opens it once and returns `null` if it can't: every caller then falls back to memory (or, for the history, to the legacy JSON file). Never let a database error reach a render.
- **Schema changes** go in `lib/db/migrations.ts` as a new SQL string appended to `MIGRATIONS` (never edit a shipped one; `PRAGMA user_version` counts them), mirrored in the Drizzle types of `lib/db/schema.ts`. They run at startup from `instrumentation.ts`. Pure database code (`lib/db/open.ts`, `kv-store.ts`, `history-store.ts`) has no `server-only` and is unit-tested on `:memory:` in `lib/db/db.test.ts`.
- A **daily backup** (`lib/db/backup.ts`, SQLite online backup) goes to `DATA_DIR/backups/monochord-YYYY-MM-DD.db`, 7 kept.
- Persistent caches (`lib/json-kv.ts`, used by `lib/lookup-cache.ts`) are stores of the `kv` table, at most 50,000 entries each, expired and oldest pruned. A legacy `DATA_DIR/<name>.json` cache is imported once, then renamed `.imported`. `DATA_DIR/instance.json` (setup wizard) is still a file. Rate limiting is in-memory per instance (`lib/rate-limit.ts`), keyed on the IP from `TRUST_PROXY_HEADER` (rightmost `X-Forwarded-For` by default), and fails open.
- **MusicBrainz answers** are cached twice in front of the 1-request-a-second queue (`mbFetch`, `lib/clients/musicbrainz.ts`): in memory (`lib/ttl-cache.ts`, 1,500 entries) and in the `kv` store `mb-responses` (`lib/persistent-tier.ts`, pure, tested), so a deploy doesn't send every page back through the queue. An entry is fresh for the call's `revalidate`; past that it is kept 30 days and only used when MusicBrainz answers 429 / 5xx / times out. Answers over 512 kB aren't stored. Stored answers are re-parsed with the call's Zod schema, so a schema change just reads old rows as missing.
- The owner's **full listening history** is kept in the `listens` and `history_meta` tables (`lib/listen-history.ts`, storage in `lib/db/history-store.ts`, pure rules in `lib/listen-history-core.ts`) and held in memory; saves write only the listens that changed. A pre-database `DATA_DIR/listens-<owner>.json` is imported once (copy kept in `DATA_DIR/backups/`, file renamed `.imported`). The first sync walks the whole history backwards with `max_ts` (1,000 listens per call, one call per second, resumable); afterwards the newest listens are topped up every `HISTORY_SYNC_INTERVAL_MINUTES` (timer started in `instrumentation.ts`) and after every owner action. A deleted listen leaves a tombstone for 48 h, so a top-up that still returns it (ListenBrainz deletes in a scheduled batch) or a sync running at the same time can't bring it back. Once a week the cached count is compared with ListenBrainz's; if ListenBrainz has more (listens imported later with old dates), the whole history is walked again. `getListenHistory()` never waits for ListenBrainz: it returns what's on disk plus a status (`empty` / `building` / `ready`); show it with `<HistoryStatusNote>`.
