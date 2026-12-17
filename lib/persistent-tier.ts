/**
 * A cache tier on a key/value store that outlives the process (the
 * SQLite `kv` table in production), for upstream answers that are slow
 * or rate-limited to get again.
 *
 * - A fresh entry (younger than `ttlMs`) is answered without calling
 *   `load`.
 * - Otherwise `load` runs; its answer is stored with the time it was
 *   saved.
 * - If `load` fails with an error `isTransient` accepts (upstream busy,
 *   timeout) and a stale entry younger than `staleMs` exists, the stale
 *   answer is returned instead of the error.
 *
 * Stored values go back through `revive` (a schema parse) on the way
 * out; an entry that no longer parses reads as missing. Store errors are
 * swallowed: the tier only ever makes things faster, never fails a call.
 * Pure (the store and the clock are passed in), unit-tested.
 */

export interface TierStore {
  get(key: string): Promise<string | null>;
  set(key: string, value: string, opts?: { ex?: number }): Promise<void>;
}

export interface PersistentTierOptions {
  store: TierStore;
  /** How long a stale answer may stand in for a failed call. */
  staleMs: number;
  /** Values longer than this (in characters) are not stored. */
  maxValueLength?: number;
  now?: () => number;
}

export interface PersistentTier {
  get<T>(
    key: string,
    ttlMs: number,
    load: () => Promise<T>,
    revive: (raw: unknown) => T,
    isTransient: (err: unknown) => boolean,
  ): Promise<T>;
}

interface Stored {
  t: number;
  d: unknown;
}

export function createPersistentTier(opts: PersistentTierOptions): PersistentTier {
  const now = opts.now ?? Date.now;
  const maxLen = opts.maxValueLength ?? 1_000_000;

  async function read<T>(key: string, revive: (raw: unknown) => T) {
    try {
      const raw = await opts.store.get(key);
      if (!raw) return null;
      const parsed = JSON.parse(raw) as Stored;
      if (typeof parsed?.t !== "number") return null;
      return { savedAt: parsed.t, value: revive(parsed.d) };
    } catch {
      return null;
    }
  }

  async function write(key: string, value: unknown) {
    try {
      const raw = JSON.stringify({ t: now(), d: value } satisfies Stored);
      if (raw.length > maxLen) return;
      await opts.store.set(key, raw, { ex: Math.ceil(opts.staleMs / 1000) });
    } catch {
      /* the tier is best effort */
    }
  }

  return {
    async get(key, ttlMs, load, revive, isTransient) {
      const kept = await read(key, revive);
      const age = kept ? now() - kept.savedAt : Infinity;
      if (kept && age < ttlMs) return kept.value;
      try {
        const value = await load();
        await write(key, value);
        return value;
      } catch (err) {
        if (kept && age < opts.staleMs && isTransient(err)) return kept.value;
        throw err;
      }
    },
  };
}
