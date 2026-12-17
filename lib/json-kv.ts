import "server-only";

import { readFileSync, renameSync } from "node:fs";
import path from "node:path";

import { dataDir, getDb } from "@/lib/db";
import { createKvStore, type KvStore } from "@/lib/db/kv-store";

export { dataDir };

/**
 * Small key/value caches, kept in the SQLite database (`kv` table, one
 * store per cache name). Replaces the JSON files the caches used to be
 * (`DATA_DIR/<fileName>`): a legacy file is imported once, then renamed
 * `<fileName>.imported`.
 *
 * Entries carry an optional expiry; expired entries read as missing and
 * are pruned regularly, and a store keeps at most `MAX_KV_ENTRIES`,
 * oldest writes evicted first.
 *
 * Never throws to callers: without a database the cache lives in memory
 * for the life of the process.
 */

export interface JsonKv {
  mget(keys: string[]): Promise<(string | null)[]>;
  get(key: string): Promise<string | null>;
  set(key: string, value: string, opts?: { ex?: number }): Promise<void>;
}

const PRUNE_EVERY_WRITES = 500;

type Entry = { v: string; exp?: number };

/** Import `DATA_DIR/<fileName>` (the old JSON cache) once. */
function importLegacy(store: KvStore, fileName: string): void {
  const file = path.join(dataDir(), fileName);
  let raw: string;
  try {
    raw = readFileSync(file, "utf8");
  } catch {
    return; // No legacy file: nothing to do.
  }
  try {
    const parsed = JSON.parse(raw) as Record<string, Entry>;
    store.importEntries(
      Object.entries(parsed)
        .filter(([, e]) => e && typeof e.v === "string")
        .map(([key, e]) => ({ key, value: e.v, exp: typeof e.exp === "number" ? e.exp : null })),
    );
    console.info(`[json-kv] imported ${fileName} into the database`);
  } catch (err) {
    console.warn(`[json-kv] couldn't import ${fileName}, starting empty:`, err);
  }
  try {
    renameSync(file, `${file}.imported`);
  } catch {
    /* read-only volume: the import simply runs again next start */
  }
}

function memoryKv(): JsonKv {
  const data = new Map<string, Entry>();
  const live = (e: Entry | undefined, now: number): e is Entry =>
    !!e && (e.exp === undefined || e.exp > now);
  return {
    async mget(keys) {
      const now = Date.now();
      return keys.map((k) => {
        const e = data.get(k);
        return live(e, now) ? e.v : null;
      });
    },
    async get(key) {
      const [v] = await this.mget([key]);
      return v ?? null;
    },
    async set(key, value, opts) {
      data.delete(key);
      data.set(key, { v: value, exp: opts?.ex ? Date.now() + opts.ex * 1000 : undefined });
      for (const k of data.keys()) {
        if (data.size <= 5_000) break;
        data.delete(k);
      }
    },
  };
}

export function createJsonKv(fileName: string): JsonKv {
  const db = getDb();
  if (!db) return memoryKv();
  const storeName = fileName.replace(/\.json$/, "");
  let store: KvStore;
  try {
    store = createKvStore(db.sqlite, storeName);
    importLegacy(store, fileName);
    store.prune();
  } catch (err) {
    console.warn(`[json-kv] ${storeName}: database unavailable, using memory:`, err);
    return memoryKv();
  }
  const fallback = memoryKv();
  let writes = 0;
  return {
    async mget(keys) {
      try {
        return store.mget(keys);
      } catch {
        return fallback.mget(keys);
      }
    },
    async get(key) {
      const [v] = await this.mget([key]);
      return v ?? null;
    },
    async set(key, value, opts) {
      try {
        store.set(key, value, opts?.ex);
        if (++writes % PRUNE_EVERY_WRITES === 0) store.prune();
      } catch (err) {
        console.warn(`[json-kv] couldn't write ${storeName}:`, err);
        await fallback.set(key, value, opts);
      }
    },
  };
}
