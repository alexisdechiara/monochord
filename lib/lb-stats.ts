import "server-only";

import { z } from "zod";

import { cacheTagsLB, lbFetch } from "@/lib/clients/listenbrainz";
import { statFromError, statOk, type StatResult } from "@/lib/stat-result";
import type { StatRange } from "@/lib/types/stat-range";

/**
 * The owner's ListenBrainz statistics, each wrapped in a `StatResult`
 * so every card can tell "here's the data (computed X h ago)" from
 * "ListenBrainz is still computing this" and from an outage.
 *
 * All calls are anonymous, cached for an hour under the user's stats
 * tag, and never throw.
 */

const HOUR = 60 * 60;
const caa = z.union([z.number(), z.string()]).nullish();
const meta = {
  range: z.string().optional(),
  last_updated: z.number().optional(),
  from_ts: z.number().optional(),
  to_ts: z.number().optional(),
};

async function stat<P, T>(
  user: string,
  path: string,
  schema: z.ZodType<P>,
  pick: (parsed: P) => { data: T; lastUpdated?: number | null },
  opts: { isEmpty?: (data: T) => boolean; notFound?: "none" | "error" } = {},
): Promise<StatResult<T>> {
  try {
    const parsed = await lbFetch(`/stats/user/${encodeURIComponent(user)}/${path}`, schema, {
      revalidate: HOUR,
      tags: [cacheTagsLB.userStats(user)],
    });
    const { data, lastUpdated } = pick(parsed);
    return statOk(data, lastUpdated, opts.isEmpty);
  } catch (err) {
    return statFromError<T>(err, { notFound: opts.notFound });
  }
}

const q = (range: StatRange, count?: number) =>
  new URLSearchParams(count ? { range, count: String(count) } : { range }).toString();

// ─── Top entities ───────────────────────────────────────────────────

const TopArtists = z.object({
  payload: z.object({
    ...meta,
    total_artist_count: z.number().optional(),
    artists: z.array(
      z.object({
        artist_name: z.string(),
        artist_mbid: z.string().nullish(),
        listen_count: z.number(),
      }),
    ),
  }),
});
export type TopArtistStat = z.infer<typeof TopArtists>["payload"];

export function getTopArtistsStat(user: string, range: StatRange, count = 25) {
  return stat(user, `artists?${q(range, count)}`, TopArtists, (p) => ({
    data: p.payload,
    lastUpdated: p.payload.last_updated,
  }), { isEmpty: (d) => d.artists.length === 0 });
}

const TopReleases = z.object({
  payload: z.object({
    ...meta,
    total_release_count: z.number().optional(),
    releases: z.array(
      z.object({
        release_name: z.string(),
        release_mbid: z.string().nullish(),
        artist_name: z.string(),
        artist_mbids: z.array(z.string()).nullish(),
        listen_count: z.number(),
        caa_id: caa,
        caa_release_mbid: z.string().nullish(),
      }),
    ),
  }),
});
export type TopReleaseStat = z.infer<typeof TopReleases>["payload"];

export function getTopReleasesStat(user: string, range: StatRange, count = 25) {
  return stat(user, `releases?${q(range, count)}`, TopReleases, (p) => ({
    data: p.payload,
    lastUpdated: p.payload.last_updated,
  }), { isEmpty: (d) => d.releases.length === 0 });
}

const TopReleaseGroups = z.object({
  payload: z.object({
    ...meta,
    total_release_group_count: z.number().optional(),
    release_groups: z.array(
      z.object({
        release_group_name: z.string(),
        release_group_mbid: z.string().nullish(),
        artist_name: z.string(),
        artist_mbids: z.array(z.string()).nullish(),
        listen_count: z.number(),
        caa_id: caa,
        caa_release_mbid: z.string().nullish(),
      }),
    ),
  }),
});
export type TopReleaseGroupStat = z.infer<typeof TopReleaseGroups>["payload"];

export function getTopReleaseGroupsStat(user: string, range: StatRange, count = 24) {
  return stat(user, `release-groups?${q(range, count)}`, TopReleaseGroups, (p) => ({
    data: p.payload,
    lastUpdated: p.payload.last_updated,
  }), { isEmpty: (d) => d.release_groups.length === 0 });
}

const TopRecordings = z.object({
  payload: z.object({
    ...meta,
    total_recording_count: z.number().optional(),
    recordings: z.array(
      z.object({
        track_name: z.string(),
        recording_mbid: z.string().nullish(),
        artist_name: z.string(),
        artist_mbids: z.array(z.string()).nullish(),
        release_name: z.string().nullish(),
        release_mbid: z.string().nullish(),
        listen_count: z.number(),
        caa_id: caa,
        caa_release_mbid: z.string().nullish(),
      }),
    ),
  }),
});
export type TopRecordingStat = z.infer<typeof TopRecordings>["payload"];

export function getTopRecordingsStat(user: string, range: StatRange, count = 25) {
  return stat(user, `recordings?${q(range, count)}`, TopRecordings, (p) => ({
    data: p.payload,
    lastUpdated: p.payload.last_updated,
  }), { isEmpty: (d) => d.recordings.length === 0 });
}

// ─── Activity ───────────────────────────────────────────────────────

const ListeningActivity = z.object({
  payload: z.object({
    ...meta,
    listening_activity: z.array(
      z.object({
        from_ts: z.number(),
        to_ts: z.number(),
        listen_count: z.number(),
        time_range: z.string(),
      }),
    ),
  }),
});
export type ListeningActivityBucket =
  z.infer<typeof ListeningActivity>["payload"]["listening_activity"][number];

export function getListeningActivityStat(user: string, range: StatRange) {
  return stat(user, `listening-activity?${q(range)}`, ListeningActivity, (p) => ({
    data: p.payload.listening_activity,
    lastUpdated: p.payload.last_updated,
  }), { isEmpty: (d) => d.every((b) => b.listen_count === 0) });
}

const DailyActivity = z.object({
  payload: z.object({
    ...meta,
    /** Keyed by weekday ("Monday"…), hours in UTC. */
    daily_activity: z.record(
      z.string(),
      z.array(z.object({ hour: z.number(), listen_count: z.number() })),
    ),
  }),
});
export type DailyActivityStat = z.infer<typeof DailyActivity>["payload"]["daily_activity"];

export function getDailyActivityStat(user: string, range: StatRange) {
  return stat(user, `daily-activity?${q(range)}`, DailyActivity, (p) => ({
    data: p.payload.daily_activity,
    lastUpdated: p.payload.last_updated,
  }), {
    isEmpty: (d) => Object.values(d).every((hours) => hours.every((h) => h.listen_count === 0)),
  });
}

const ArtistMap = z.object({
  payload: z.object({
    ...meta,
    artist_map: z.array(
      z.object({
        /** ISO 3166-1 alpha-3. */
        country: z.string(),
        artist_count: z.number(),
        listen_count: z.number().optional(),
      }).passthrough(),
    ),
  }),
});
export type ArtistMapEntry = z.infer<typeof ArtistMap>["payload"]["artist_map"][number];

export function getArtistMapStat(user: string, range: StatRange) {
  return stat(user, `artist-map?${q(range)}`, ArtistMap, (p) => ({
    data: p.payload.artist_map,
    lastUpdated: p.payload.last_updated,
  }));
}

const EraActivity = z.object({
  payload: z.object({
    ...meta,
    era_activity: z.array(z.object({ year: z.number(), listen_count: z.number() })),
  }),
});
export type EraActivityEntry = z.infer<typeof EraActivity>["payload"]["era_activity"][number];

export function getEraActivityStat(user: string, range: StatRange) {
  return stat(user, `era-activity?${q(range)}`, EraActivity, (p) => ({
    data: p.payload.era_activity,
    lastUpdated: p.payload.last_updated,
  }));
}

// genre-activity answers `{ result: [...] }`, with no payload wrapper,
// range or last_updated.
const GenreActivity = z.object({
  result: z.array(
    z.object({ genre: z.string(), hour: z.number(), listen_count: z.number() }),
  ),
});
export type GenreActivityEntry = z.infer<typeof GenreActivity>["result"][number];

export function getGenreActivityStat(user: string, range: StatRange) {
  return stat(user, `genre-activity?${q(range)}`, GenreActivity, (p) => ({
    data: p.result,
    lastUpdated: null,
  }));
}

const ArtistEvolution = z.object({
  payload: z.object({
    ...meta,
    artist_evolution_activity: z.array(
      z.object({
        time_unit: z.union([z.string(), z.number()]),
        artist_mbid: z.string().nullish(),
        artist_name: z.string(),
        listen_count: z.number(),
      }),
    ),
  }),
});
export type ArtistEvolutionEntry =
  z.infer<typeof ArtistEvolution>["payload"]["artist_evolution_activity"][number];

export function getArtistEvolutionStat(user: string, range: StatRange) {
  return stat(user, `artist-evolution-activity?${q(range)}`, ArtistEvolution, (p) => ({
    data: p.payload.artist_evolution_activity,
    lastUpdated: p.payload.last_updated,
  }));
}

// ─── Year in Music ──────────────────────────────────────────────────

const YearInMusic = z.object({
  payload: z.object({
    user_name: z.string().optional(),
    year: z.number().optional(),
    // Large, evolving object (top artists, new releases, playlists…):
    // pages read the parts they render.
    data: z.record(z.string(), z.unknown()).nullish(),
  }),
});
export type YearInMusicData = Record<string, unknown>;

/** 404 = no Year in Music for that year → `none`, not an error. */
export function getYearInMusicStat(user: string, year: number) {
  return stat<z.infer<typeof YearInMusic>, YearInMusicData>(
    user,
    `year-in-music/${year}`,
    YearInMusic,
    (p) => ({ data: p.payload.data ?? {}, lastUpdated: null }),
    { isEmpty: (d) => Object.keys(d).length === 0, notFound: "none" },
  );
}
