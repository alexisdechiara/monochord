/**
 * Key/value store on the `kv` table, one namespace (`store`) per cache.
 * Pure database code (no `server-only`) so it can be unit-tested on an
 * in-memory database.
 */
import type { Sqlite } from "./open.ts";

/** Most entries one store keeps; the oldest writes are evicted beyond it. */
export const MAX_KV_ENTRIES = 50_000;

export interface KvStore {
  mget(keys: string[], now?: number): (string | null)[];
  set(key: string, value: string, ttlSeconds?: number, now?: number): void;
  /** Drop expired entries and the oldest beyond `max`. Returns rows removed. */
  prune(now?: number, max?: number): number;
  count(): number;
  /** Empty the store. Returns rows removed. */
  clear(): number;
  /** Bulk insert (legacy import), keeping the newer value on conflict. */
  importEntries(entries: { key: string; value: string; exp: number | null }[], now?: number): void;
}

export function createKvStore(db: Sqlite, store: string): KvStore {
  const get = db.prepare<[string, string, number], { value: string }>(
    "SELECT value FROM kv WHERE store = ? AND key = ? AND (exp IS NULL OR exp > ?)",
  );
  const put = db.prepare(
    `INSERT INTO kv (store, key, value, exp, updated_at) VALUES (?, ?, ?, ?, ?)
     ON CONFLICT (store, key) DO UPDATE SET value = excluded.value, exp = excluded.exp, updated_at = excluded.updated_at`,
  );
  const putIfAbsent = db.prepare(
    `INSERT INTO kv (store, key, value, exp, updated_at) VALUES (?, ?, ?, ?, ?)
     ON CONFLICT (store, key) DO NOTHING`,
  );
  const dropExpired = db.prepare("DELETE FROM kv WHERE store = ? AND exp IS NOT NULL AND exp <= ?");
  const countStmt = db.prepare<[string], { n: number }>("SELECT COUNT(*) AS n FROM kv WHERE store = ?");
  const dropOldest = db.prepare(
    `DELETE FROM kv WHERE store = ? AND key IN (
       SELECT key FROM kv WHERE store = ? ORDER BY updated_at ASC LIMIT ?)`,
  );

  return {
    mget(keys, now = Date.now()) {
      return keys.map((k) => get.get(store, k, now)?.value ?? null);
    },
    set(key, value, ttlSeconds, now = Date.now()) {
      put.run(store, key, value, ttlSeconds ? now + ttlSeconds * 1000 : null, now);
    },
    prune(now = Date.now(), max = MAX_KV_ENTRIES) {
      return db.transaction(() => {
        let removed = dropExpired.run(store, now).changes;
        const n = countStmt.get(store)?.n ?? 0;
        if (n > max) removed += dropOldest.run(store, store, n - max).changes;
        return removed;
      })();
    },
    clear() {
      return db.prepare("DELETE FROM kv WHERE store = ?").run(store).changes;
    },
    count() {
      return countStmt.get(store)?.n ?? 0;
    },
    importEntries(entries, now = Date.now()) {
      db.transaction(() => {
        for (const e of entries) {
          if (e.exp !== null && e.exp <= now) continue;
          putIfAbsent.run(store, e.key, e.value, e.exp, now);
        }
      })();
    },
  };
}

/** Entries per store, for the admin's data page. */
export function kvStoreCounts(db: Sqlite): { store: string; count: number }[] {
  return db
    .prepare<[], { store: string; count: number }>(
      "SELECT store, COUNT(*) AS count FROM kv GROUP BY store ORDER BY store",
    )
    .all();
}
