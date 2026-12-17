import "server-only";

import { inBackground } from "@/lib/background-work";
import { getArtistReleaseGroups } from "@/lib/clients/musicbrainz";
import { createJsonKv } from "@/lib/json-kv";
import { ownerUsername } from "@/lib/owner-name";
import type { WarmArtist } from "@/lib/cache-warmup-core";
import { parseStored, recentReleases, type StoredReleases } from "@/lib/recent-releases-core";

/**
 * Recent releases of the owner's most played artists, refreshed in the
 * background by the cache warm-up (`lib/cache-warmup.ts`) at most once a
 * day, and kept in the `recent-releases` store. Each artist costs one or
 * two MusicBrainz calls in the queue's background lane, behind visitors;
 * the discographies are also cached by the MusicBrainz client itself.
 * Pages only read the stored list: a render never waits for MusicBrainz.
 */
export const RELEASE_ARTISTS = 40;
const REFRESH_MS = 24 * 60 * 60_000;
/** A failed run is retried at the next warm-up, but not sooner than this. */
const RETRY_MS = 3 * 60 * 60_000;

const KEY = Symbol.for("monochord.recent-releases");
const g = globalThis as unknown as {
  [KEY]?: { kv: ReturnType<typeof createJsonKv> | null; running: boolean; failedAt: number };
};
const rt = (g[KEY] ??= { kv: null, running: false, failedAt: 0 });
const kv = () => (rt.kv ??= createJsonKv("recent-releases"));
const storeKey = () => `v1:${ownerUsername().toLowerCase()}`;

/** What the overview shows; null until the first run has finished. */
export async function getRecentReleases(): Promise<StoredReleases | null> {
  try {
    return parseStored(await kv().get(storeKey()));
  } catch {
    return null;
  }
}

/** Recompute when the stored list is a day old. Never throws. */
export async function refreshRecentReleases(artists: WarmArtist[], force = false): Promise<number | null> {
  if (rt.running || artists.length === 0) return null;
  const now = Date.now();
  if (!force && now - rt.failedAt < RETRY_MS) return null;
  const stored = await getRecentReleases();
  if (!force && stored && now - stored.computedAt < REFRESH_MS) return null;
  rt.running = true;
  try {
    const found: { mbid: string; name: string; groups: Awaited<ReturnType<typeof getArtistReleaseGroups>> }[] = [];
    let failures = 0;
    for (const a of artists.slice(0, RELEASE_ARTISTS)) {
      try {
        found.push({ ...a, groups: await inBackground(() => getArtistReleaseGroups(a.mbid)) });
      } catch {
        failures++;
      }
    }
    // MusicBrainz down for most of them: keep yesterday's list.
    if (found.length === 0 || failures > found.length) {
      rt.failedAt = now;
      return null;
    }
    const value: StoredReleases = {
      version: 1,
      computedAt: now,
      artistsChecked: found.length,
      releases: recentReleases(found, now),
    };
    await kv().set(storeKey(), JSON.stringify(value));
    return value.releases.length;
  } catch (err) {
    rt.failedAt = now;
    console.warn("[releases] stopped:", err instanceof Error ? err.message : err);
    return null;
  } finally {
    rt.running = false;
  }
}
