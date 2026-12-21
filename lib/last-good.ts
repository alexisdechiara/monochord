/**
 * The last good answer of an upstream call, kept where it outlives the
 * process (the SQLite `kv` table in production). It serves twice:
 *
 * - when the service fails, it stands in: a visitor sees the numbers of
 *   an hour ago instead of an error;
 * - after a restart it seeds the empty in-memory cache
 *   (`lib/swr-cache.ts`), so the first pages after a deploy don't wait
 *   for the service either.
 *
 * Freshness is the business of that in-memory cache; here an answer has
 * an age, nothing more.
 *
 * `forgetPrefix()` says "the owner just changed this data": answers
 * stored before that moment no longer count, so an outage right after
 * removing a listen doesn't show it again. That mark lives in memory;
 * after a restart an older answer may show once, which is harmless.
 *
 * Store errors are swallowed, values that are too large aren't kept.
 * Pure (the store and the clock are passed in), unit-tested.
 */
import type { TierStore } from "./persistent-tier.ts";

export interface LastGoodOptions {
  store: TierStore;
  /** How long an answer may stand in for a failed call. */
  keepMs: number;
  /** Serialized values longer than this (in characters) are not stored. */
  maxValueLength: number;
  now?: () => number;
}

export interface LastGood {
  /** Keeps `value` as the last good answer for `key`. Never throws. */
  remember(key: string, value: unknown): Promise<void>;
  /** The stored answer for `key` when one still counts, else null. Never throws. */
  recall(key: string): Promise<{ value: unknown; savedAt: number } | null>;
  /** Answers stored until now under keys starting with `prefix` no longer count. */
  forgetPrefix(prefix: string): void;
}

interface Stored {
  t: number;
  d: unknown;
}

export function createLastGood(opts: LastGoodOptions): LastGood {
  const now = opts.now ?? Date.now;
  const floors = new Map<string, number>();

  return {
    async remember(key, value) {
      try {
        const raw = JSON.stringify({ t: now(), d: value } satisfies Stored);
        if (raw === undefined || raw.length > opts.maxValueLength) return;
        await opts.store.set(key, raw, { ex: Math.ceil(opts.keepMs / 1000) });
      } catch {
        /* best effort */
      }
    },

    async recall(key) {
      try {
        const raw = await opts.store.get(key);
        if (!raw) return null;
        const parsed = JSON.parse(raw) as Stored;
        if (typeof parsed?.t !== "number" || !("d" in parsed)) return null;
        if (now() - parsed.t >= opts.keepMs) return null;
        for (const [prefix, at] of floors) {
          if (parsed.t <= at && key.startsWith(prefix)) return null;
        }
        return { value: parsed.d, savedAt: parsed.t };
      } catch {
        return null;
      }
    },

    forgetPrefix(prefix) {
      floors.set(prefix, now());
    },
  };
}
