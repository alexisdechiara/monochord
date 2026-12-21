/**
 * A small in-memory cache with "stale while revalidate":
 *
 * - younger than `freshMs`: the stored value, no call;
 * - older, but within `staleMs` more: the stored value **at once**, and
 *   one refresh in the background (the next reader gets the new value);
 * - older still, or never seen: the caller waits for `load()`.
 *
 * Readers of the same key share one `load()` (a page that renders the
 * same number in three places makes one call). A failed load stores
 * nothing; a failed background refresh keeps the old value and waits a
 * little before trying again, so a service that is down isn't asked on
 * every page view.
 *
 * `invalidate()` forgets entries (after the owner changed something) and
 * makes sure a load already on its way doesn't put the old answer back.
 *
 * Bounded twice: `maxEntries`, and `maxWeight` when values are weighed
 * (`weigh`, e.g. the length of a stored body), the least recently used
 * going first. A value heavier than the whole budget isn't stored.
 *
 * Nothing here is persistent. What must survive a restart lives in a
 * store next to it (`lib/last-good.ts`); `seed()` puts such a value back
 * with its real age, so the first reader after a restart is served at
 * once like any other.
 *
 * Pure (the clock is injectable), unit-tested.
 */
export interface SwrPolicy {
  freshMs: number;
  /** How long past `freshMs` the old value may still be served while refreshing. */
  staleMs: number;
}

export interface SwrCache {
  get<T>(key: string, policy: SwrPolicy, load: () => Promise<T>): Promise<T>;
  has(key: string): boolean;
  /** Puts back a value kept elsewhere, as it was at `storedAt`. Does nothing when `key` is held. */
  seed(key: string, value: unknown, storedAt: number): void;
  /** Forgets every entry whose key matches. Returns how many were dropped. */
  invalidate(match: (key: string) => boolean): number;
  size(): number;
}

export interface SwrOptions {
  maxEntries: number;
  /** Total weight kept, with `weigh`. */
  maxWeight?: number;
  weigh?: (value: unknown) => number;
  now?: () => number;
}

interface Entry {
  value: unknown;
  weight: number;
  storedAt: number;
  /** No background refresh before this time (set after one failed). */
  retryAt: number;
}

interface Flight {
  promise: Promise<unknown>;
  cancelled: boolean;
}

/** Wait after a failed background refresh: the freshness time, within 5 s to 60 s. */
function retryDelay(freshMs: number): number {
  return Math.min(Math.max(freshMs, 5_000), 60_000);
}

export function createSwrCache(opts: SwrOptions): SwrCache {
  const now = opts.now ?? Date.now;
  const maxWeight = opts.maxWeight ?? Infinity;
  const entries = new Map<string, Entry>();
  const flights = new Map<string, Flight>();
  let weight = 0;

  function drop(key: string) {
    const entry = entries.get(key);
    if (!entry) return;
    weight -= entry.weight;
    entries.delete(key);
  }

  function store(key: string, value: unknown, storedAt: number) {
    drop(key);
    const w = opts.weigh ? opts.weigh(value) : 0;
    if (w > maxWeight) return;
    entries.set(key, { value, weight: w, storedAt, retryAt: 0 });
    weight += w;
    while (entries.size > opts.maxEntries || weight > maxWeight) {
      const oldest = entries.keys().next();
      if (oldest.done) break;
      drop(oldest.value);
    }
  }

  function fly<T>(key: string, load: () => Promise<T>): Promise<T> {
    const existing = flights.get(key);
    if (existing) return existing.promise as Promise<T>;
    const flight: Flight = { cancelled: false, promise: Promise.resolve() };
    flight.promise = (async () => load())()
      .then((value) => {
        if (!flight.cancelled) store(key, value, now());
        return value;
      })
      .finally(() => {
        if (flights.get(key) === flight) flights.delete(key);
      });
    flights.set(key, flight);
    return flight.promise as Promise<T>;
  }

  return {
    get<T>(key: string, policy: SwrPolicy, load: () => Promise<T>): Promise<T> {
      const t = now();
      const hit = entries.get(key);
      if (hit) {
        const age = t - hit.storedAt;
        if (age < policy.freshMs) {
          // Most recently used last: the oldest entry is the first to go.
          entries.delete(key);
          entries.set(key, hit);
          return Promise.resolve(hit.value as T);
        }
        if (age < policy.freshMs + policy.staleMs) {
          if (t >= hit.retryAt && !flights.has(key)) {
            fly(key, load).catch(() => {
              if (entries.get(key) === hit) hit.retryAt = now() + retryDelay(policy.freshMs);
            });
          }
          return Promise.resolve(hit.value as T);
        }
        drop(key);
      }
      return fly(key, load);
    },

    has: (key) => entries.has(key),

    seed(key, value, storedAt) {
      if (!entries.has(key)) store(key, value, Math.min(storedAt, now()));
    },

    invalidate(match) {
      let dropped = 0;
      for (const key of [...entries.keys()]) {
        if (match(key)) {
          drop(key);
          dropped += 1;
        }
      }
      for (const [key, flight] of [...flights]) {
        if (match(key)) {
          flight.cancelled = true;
          flights.delete(key);
        }
      }
      return dropped;
    },

    size: () => entries.size,
  };
}
