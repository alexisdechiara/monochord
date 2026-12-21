/**
 * Looks up many small things by key when the service answers in
 * batches and the answers hardly ever change (the name, artist and
 * cover of a recording): each one is kept on its own in a store that
 * outlives the process, and only the keys never seen are asked for.
 *
 * Kept one by one rather than as batches because lists shift: one more
 * love at the top would change every batch below it, and none of the
 * stored answers would fit any more.
 *
 * A key the service doesn't know is remembered too, for as long as
 * `keepSeconds(null)` says. A batch that fails leaves its keys out of
 * the result and out of the store: they are asked for again next time.
 *
 * Pure (the store is passed in), unit-tested.
 */
export interface KeyedStore {
  mget(keys: string[]): Promise<(string | null)[]>;
  set(key: string, value: string, opts?: { ex?: number }): Promise<void>;
}

export interface KeyedLookup<T> {
  store: KeyedStore;
  keys: readonly string[];
  /** Asks the service for up to `batch` keys. Keys left out of the answer are unknown to it. */
  load: (keys: string[]) => Promise<ReadonlyMap<string, T>>;
  batch: number;
  /** Turns a stored value back into a `T`; null when it no longer reads as one. */
  revive: (raw: unknown) => T | null;
  /** How long to keep an answer, or (null) the fact that there is none. */
  keepSeconds: (value: T | null) => number;
}

export async function keyedLookup<T>(opts: KeyedLookup<T>): Promise<Map<string, T>> {
  const keys = [...new Set(opts.keys)];
  const found = new Map<string, T>();
  if (keys.length === 0) return found;

  const kept = await opts.store.mget(keys).catch(() => keys.map(() => null));
  const missing: string[] = [];
  keys.forEach((key, i) => {
    const raw = kept[i];
    if (raw === null || raw === undefined) return void missing.push(key);
    try {
      const parsed: unknown = JSON.parse(raw);
      if (parsed === null) return; // Known to be unknown.
      const value = opts.revive(parsed);
      if (value === null) missing.push(key);
      else found.set(key, value);
    } catch {
      missing.push(key);
    }
  });

  const batches: string[][] = [];
  for (let i = 0; i < missing.length; i += opts.batch) batches.push(missing.slice(i, i + opts.batch));
  await Promise.all(
    batches.map(async (batch) => {
      let answer: ReadonlyMap<string, T>;
      try {
        answer = await opts.load(batch);
      } catch {
        return; // Best effort: these keys stay without an answer this time.
      }
      for (const key of batch) {
        const value = answer.get(key) ?? null;
        if (value !== null) found.set(key, value);
        void opts.store.set(key, JSON.stringify(value), { ex: opts.keepSeconds(value) }).catch(() => {});
      }
    }),
  );
  return found;
}
