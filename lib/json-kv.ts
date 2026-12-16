import "server-only";

import { randomUUID } from "node:crypto";
import { mkdir, readFile, rename, unlink, writeFile } from "node:fs/promises";
import path from "node:path";

/**
 * Tiny key/value store persisted as one JSON file under `DATA_DIR`
 * (`/data` in the Docker image, `.data/` locally).
 *
 * Replaces the Upstash Redis caches Achordion used. Monochord is a
 * single container, so the store lives in memory and is flushed to
 * disk (debounced, atomic temp-file + rename) after writes. Entries
 * carry an optional expiry; expired entries read as missing and are
 * dropped (from memory and disk) on the next flush, and a file keeps at
 * most `MAX_ENTRIES`, oldest writes evicted first.
 *
 * Never throws to callers: a broken or missing file means an empty
 * cache, not a crashed render.
 */

type Entry = { v: string; exp?: number };

export function dataDir(): string {
  return process.env.DATA_DIR || path.join(process.cwd(), ".data");
}

const FLUSH_DELAY_MS = 2_000;
/** Most entries one file keeps; the oldest writes are dropped beyond it. */
export const MAX_ENTRIES = 20_000;

export interface JsonKv {
  mget(keys: string[]): Promise<(string | null)[]>;
  get(key: string): Promise<string | null>;
  set(key: string, value: string, opts?: { ex?: number }): Promise<void>;
}

export function createJsonKv(fileName: string): JsonKv {
  const file = () => path.join(dataDir(), fileName);
  let data: Map<string, Entry> | null = null;
  let loading: Promise<Map<string, Entry>> | null = null;
  let flushTimer: ReturnType<typeof setTimeout> | null = null;

  async function load(): Promise<Map<string, Entry>> {
    if (data) return data;
    if (!loading) {
      loading = (async () => {
        try {
          const raw = await readFile(file(), "utf8");
          const parsed = JSON.parse(raw) as Record<string, Entry>;
          data = new Map(Object.entries(parsed));
        } catch {
          data = new Map();
        }
        return data;
      })();
    }
    return loading;
  }

  function isLive(e: Entry | undefined, now: number): e is Entry {
    return !!e && (e.exp === undefined || e.exp > now);
  }

  async function flush() {
    flushTimer = null;
    if (!data) return;
    const now = Date.now();
    // Expired entries leave memory too, not just the file.
    for (const [k, e] of data) if (!isLive(e, now)) data.delete(k);
    // A Map iterates in insertion order and set() re-inserts, so the
    // first keys are the least recently written ones.
    for (const k of data.keys()) {
      if (data.size <= MAX_ENTRIES) break;
      data.delete(k);
    }
    const out: Record<string, Entry> = Object.fromEntries(data);
    // One temp file per write: two overlapping writes must never
    // interleave in the same file before the atomic rename.
    const tmp = `${file()}.${process.pid}.${randomUUID()}.tmp`;
    try {
      await mkdir(dataDir(), { recursive: true });
      await writeFile(tmp, JSON.stringify(out));
      await rename(tmp, file());
    } catch (err) {
      console.warn(`[json-kv] couldn't write ${fileName}:`, err);
      await unlink(tmp).catch(() => {});
    }
  }

  function scheduleFlush() {
    if (flushTimer) return;
    flushTimer = setTimeout(() => void flush(), FLUSH_DELAY_MS);
  }

  return {
    async mget(keys) {
      const map = await load();
      const now = Date.now();
      return keys.map((k) => {
        const e = map.get(k);
        return isLive(e, now) ? e.v : null;
      });
    },
    async get(key) {
      const [v] = await this.mget([key]);
      return v ?? null;
    },
    async set(key, value, opts) {
      const map = await load();
      map.delete(key);
      map.set(key, {
        v: value,
        exp: opts?.ex ? Date.now() + opts.ex * 1000 : undefined,
      });
      scheduleFlush();
    },
  };
}
