/**
 * A few seconds of in-memory memo with single-flight, for the live
 * polling routes. Every visitor polls the same owner's data, so N
 * viewers polling every 10–15 s cost one ListenBrainz call per TTL
 * instead of N. Failures are not memoized: the next caller retries.
 */

interface Slot<T> {
  value?: T;
  at: number;
  pending: Promise<T> | null;
}

export interface ShortMemo {
  get<T>(key: string, ttlMs: number, fn: () => Promise<T>, now?: () => number): Promise<T>;
}

export function createShortMemo(): ShortMemo {
  const slots = new Map<string, Slot<unknown>>();
  return {
    get<T>(key: string, ttlMs: number, fn: () => Promise<T>, now = Date.now) {
      const slot = (slots.get(key) ?? { at: 0, pending: null }) as Slot<T>;
      slots.set(key, slot);
      if ("value" in slot && now() - slot.at < ttlMs) return Promise.resolve(slot.value as T);
      slot.pending ??= fn()
        .then((v) => {
          slot.value = v;
          slot.at = now();
          return v;
        })
        .finally(() => {
          slot.pending = null;
        });
      return slot.pending;
    },
  };
}

const KEY = Symbol.for("monochord.short-memo");
const g = globalThis as unknown as { [KEY]?: ShortMemo };
/** Process-wide memo shared by the route bundles. */
export const shortMemo: ShortMemo = (g[KEY] ??= createShortMemo());
