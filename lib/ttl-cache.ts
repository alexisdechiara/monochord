/**
 * Small in-memory cache with per-entry TTL, a size cap (oldest entry
 * dropped first) and single-flight: concurrent callers for one key
 * share one load. Failures are not cached. Pure, unit-tested.
 */

interface Entry<T> {
  value: T;
  expiresAt: number;
}

export interface TtlCache<T> {
  get(key: string, ttlMs: number, load: () => Promise<T>): Promise<T>;
  /** Cached value if still fresh, else undefined. */
  peek(key: string): T | undefined;
  size(): number;
}

export function createTtlCache<T>(max: number, now: () => number = Date.now): TtlCache<T> {
  const entries = new Map<string, Entry<T>>();
  const inFlight = new Map<string, Promise<T>>();

  function peek(key: string): T | undefined {
    const e = entries.get(key);
    if (!e) return undefined;
    if (e.expiresAt <= now()) {
      entries.delete(key);
      return undefined;
    }
    return e.value;
  }

  return {
    peek,
    size: () => entries.size,
    get(key, ttlMs, load) {
      const hit = peek(key);
      if (hit !== undefined) return Promise.resolve(hit);
      const pending = inFlight.get(key);
      if (pending) return pending;
      const run = load()
        .then((value) => {
          entries.delete(key);
          entries.set(key, { value, expiresAt: now() + ttlMs });
          while (entries.size > max) {
            const oldest = entries.keys().next().value;
            if (oldest === undefined) break;
            entries.delete(oldest);
          }
          return value;
        })
        .finally(() => inFlight.delete(key));
      inFlight.set(key, run);
      return run;
    },
  };
}
