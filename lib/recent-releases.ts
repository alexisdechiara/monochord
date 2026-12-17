import "server-only";

import { inBackground } from "@/lib/background-work";
import { getArtistReleaseGroups } from "@/lib/clients/musicbrainz";
import { createJsonKv } from "@/lib/json-kv";
import { ownerUsername } from "@/lib/owner-name";
import { artistsToWarm } from "@/lib/cache-warmup-core";
import { topsOf } from "@/lib/listen-aggregate";
import type { StoredListen } from "@/lib/listen-history-core";
import { getSetting, setSetting } from "@/lib/settings";
import {
  DEFAULT_FOLLOW_RULE,
  MAX_FOLLOWED,
  followRuleKey,
  followRuleSchema,
  parseStored,
  pickFollowed,
  recentReleases,
  type FollowRule,
  type StoredReleases,
} from "@/lib/recent-releases-core";

/**
 * Recent releases of the artists the owner follows (setting
 * `releases.follow`, see `followRuleSchema`), refreshed in the
 * background by the cache warm-up (`lib/cache-warmup.ts`) at most once a
 * day, and kept in the `recent-releases` store. Each artist costs one or
 * two MusicBrainz calls in the queue's background lane, behind visitors;
 * the discographies are also cached by the MusicBrainz client itself.
 * Pages only read the stored list: a render never waits for MusicBrainz.
 */
const SETTING = "releases.follow";

export function getFollowRule(): FollowRule {
  return getSetting(SETTING, followRuleSchema, DEFAULT_FOLLOW_RULE);
}

export function saveFollowRule(rule: FollowRule): boolean {
  return setSetting(SETTING, rule);
}

/** The artists `rule` picks from this history. */
export function followedArtists(listens: StoredListen[], rule: FollowRule = getFollowRule()) {
  const nowTs = Math.floor(Date.now() / 1000);
  return pickFollowed(rule, artistsToWarm(listens, nowTs, MAX_FOLLOWED), topsOf(listens, 2000).artists);
}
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

/**
 * Recompute when the stored list is a day old or was made under another
 * rule. `force` (the owner just changed the rule) skips both waits.
 * Never throws.
 */
export async function refreshRecentReleases(listens: StoredListen[], force = false): Promise<number | null> {
  if (rt.running) return null;
  const rule = getFollowRule();
  const artists = followedArtists(listens, rule);
  if (artists.length === 0) return null;
  const now = Date.now();
  if (!force && now - rt.failedAt < RETRY_MS) return null;
  const stored = await getRecentReleases();
  const sameRule = (stored?.rule ?? followRuleKey(DEFAULT_FOLLOW_RULE)) === followRuleKey(rule);
  if (!force && stored && sameRule && now - stored.computedAt < REFRESH_MS) return null;
  rt.running = true;
  try {
    const found: { mbid: string; name: string; groups: Awaited<ReturnType<typeof getArtistReleaseGroups>> }[] = [];
    let failures = 0;
    for (const a of artists) {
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
      rule: followRuleKey(rule),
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
