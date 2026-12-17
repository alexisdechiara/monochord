/**
 * Recent and upcoming releases by the owner's most played artists, from
 * their MusicBrainz discographies. Pure and client-safe; the server side
 * (`lib/recent-releases.ts`) fetches the discographies in the background
 * and stores the result, so no page render waits for MusicBrainz.
 */

/** What this module reads of a MusicBrainz release group. */
export interface ReleaseGroupLike {
  id: string;
  title: string;
  "primary-type"?: string | null;
  "secondary-types"?: string[];
  "first-release-date"?: string | null;
}

export interface RecentRelease {
  /** Release-group MBID. */
  mbid: string;
  title: string;
  type: "Album" | "EP" | "Single";
  /** "YYYY-MM-DD" or "YYYY-MM" (MusicBrainz's precision). */
  date: string;
  artist: string;
  artistMbid: string;
  /** Out after today. */
  upcoming: boolean;
}

export const RELEASE_TYPES = ["Album", "EP", "Single"] as const;
/** Kept: a mixtape is a real release (see bucketDiscography). */
const KEPT_SECONDARY = new Set(["Mixtape/Street"]);

export const PAST_DAYS = 120;
export const UPCOMING_DAYS = 180;
export const MAX_RELEASES = 24;

const DAY_MS = 86_400_000;

/**
 * A date MusicBrainz gives as "YYYY-MM-DD" or "YYYY-MM", as the first
 * day it can be (UTC ms). A bare year is too vague to call recent.
 */
export function releaseDateMs(date: string | null | undefined): number | null {
  const m = /^(\d{4})-(\d{2})(?:-(\d{2}))?$/.exec(date ?? "");
  if (!m) return null;
  const ms = Date.UTC(Number(m[1]), Number(m[2]) - 1, m[3] ? Number(m[3]) : 1);
  return Number.isNaN(ms) ? null : ms;
}

function isWanted(rg: ReleaseGroupLike): rg is ReleaseGroupLike & { "primary-type": RecentRelease["type"] } {
  if (!(RELEASE_TYPES as readonly string[]).includes(rg["primary-type"] ?? "")) return false;
  return (rg["secondary-types"] ?? []).every((s) => KEPT_SECONDARY.has(s));
}

/**
 * The releases out in the last `PAST_DAYS` days or due in the next
 * `UPCOMING_DAYS`, newest first (upcoming ones first, soonest first),
 * each release group once even when several of the artists share it.
 * `artists` is in the owner's order (most played first); a shared
 * release is credited to the first one.
 */
export function recentReleases(
  artists: ReadonlyArray<{ mbid: string; name: string; groups: readonly ReleaseGroupLike[] }>,
  nowMs: number,
  limit = MAX_RELEASES,
): RecentRelease[] {
  const today = Math.floor(nowMs / DAY_MS) * DAY_MS;
  const from = today - PAST_DAYS * DAY_MS;
  const to = today + UPCOMING_DAYS * DAY_MS;
  const seen = new Set<string>();
  const out: { r: RecentRelease; ms: number }[] = [];
  for (const a of artists) {
    for (const rg of a.groups) {
      if (seen.has(rg.id) || !isWanted(rg)) continue;
      const ms = releaseDateMs(rg["first-release-date"]);
      if (ms === null || ms < from || ms > to) continue;
      seen.add(rg.id);
      out.push({
        ms,
        r: {
          mbid: rg.id,
          title: rg.title,
          type: rg["primary-type"],
          date: rg["first-release-date"]!,
          artist: a.name,
          artistMbid: a.mbid,
          upcoming: ms > today,
        },
      });
    }
  }
  const upcoming = out.filter((x) => x.r.upcoming).sort((x, y) => x.ms - y.ms);
  const past = out.filter((x) => !x.r.upcoming).sort((x, y) => y.ms - x.ms);
  // Past releases are the point of the card: upcoming ones take at most a third.
  const up = upcoming.slice(0, Math.ceil(limit / 3));
  return [...up, ...past].slice(0, limit).map((x) => x.r);
}

/** The stored result, as `lib/recent-releases.ts` keeps it. */
export interface StoredReleases {
  version: 1;
  /** Unix ms. */
  computedAt: number;
  artistsChecked: number;
  releases: RecentRelease[];
}

export function parseStored(raw: string | null): StoredReleases | null {
  if (!raw) return null;
  try {
    const v = JSON.parse(raw) as StoredReleases;
    return v && v.version === 1 && Array.isArray(v.releases) ? v : null;
  } catch {
    return null;
  }
}
