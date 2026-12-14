import "server-only";

import { createJsonKv, type JsonKv } from "@/lib/json-kv";

/**
 * Persistent cache for "name → URL" lookups (artist photos, album covers).
 *
 * Next's data cache lives inside the container and is wiped on every
 * deploy, so without this each new image re-resolved every artist photo and
 * cover through MusicBrainz's 1 request/second queue, which also delayed
 * every other page waiting on MusicBrainz. Results (misses included, for a
 * shorter time) are kept in `DATA_DIR/<file>`, on the volume, and concurrent
 * requests for the same key share one lookup.
 */
const HIT_TTL_SECONDS = 30 * 24 * 60 * 60;
// Short, so a miss caused by a slow or failing upstream (MusicBrainz's
// queue, a timeout) heals within hours instead of sticking for a day.
const MISS_TTL_SECONDS = 6 * 60 * 60;
const MISS = "__none__";

const stores = new Map<string, JsonKv>();
const inFlight = new Map<string, Promise<string | null>>();

function store(file: string): JsonKv {
  let kv = stores.get(file);
  if (!kv) {
    kv = createJsonKv(file);
    stores.set(file, kv);
  }
  return kv;
}

export async function cachedLookup(
  file: string,
  key: string,
  resolve: () => Promise<string | null>,
): Promise<string | null> {
  const kv = store(file);
  const cached = await kv.get(key).catch(() => null);
  if (cached !== null) return cached === MISS ? null : cached;

  const flightKey = `${file}:${key}`;
  const pending = inFlight.get(flightKey);
  if (pending) return pending;

  const run = (async () => {
    try {
      const value = await resolve();
      await kv
        .set(key, value ?? MISS, {
          ex: value ? HIT_TTL_SECONDS : MISS_TTL_SECONDS,
        })
        .catch(() => {});
      return value;
    } finally {
      inFlight.delete(flightKey);
    }
  })();
  inFlight.set(flightKey, run);
  return run;
}

/** Case- and accent-insensitive key for a name. */
export function nameKey(s: string): string {
  return s
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Lower-level access for callers that decide themselves what to cache
 * (e.g. skip a miss caused by a failed upstream call).
 */
export async function readCached(
  file: string,
  key: string,
): Promise<{ hit: true; value: string | null } | { hit: false }> {
  const cached = await store(file).get(key).catch(() => null);
  if (cached === null) return { hit: false };
  return { hit: true, value: cached === MISS ? null : cached };
}

export async function writeCached(
  file: string,
  key: string,
  value: string | null,
): Promise<void> {
  await store(file)
    .set(key, value ?? MISS, { ex: value ? HIT_TTL_SECONDS : MISS_TTL_SECONDS })
    .catch(() => {});
}
