import "server-only";

import { z } from "zod";

import { PATIENCE_MS, lbFetch } from "@/lib/clients/listenbrainz";
import { createJsonKv } from "@/lib/json-kv";
import { settlesWithin } from "@/lib/settles-within";
import { statFromError, statOk, type StatResult } from "@/lib/stat-result";
import type { StatRange } from "@/lib/types/stat-range";

/**
 * The owner's ListenBrainz statistics, each wrapped in a `StatResult`
 * so every card can tell "here's the data (computed X h ago)" from
 * "ListenBrainz is still computing this" and from an outage.
 *
 * All calls are anonymous, cached for an hour in memory, and never
 * throw. The last answer with data is kept on the volume and shown
 * (with its date) while ListenBrainz has nothing newer, or takes too
 * long to say.
 */

const HOUR = 60 * 60;
const caa = z.union([z.number(), z.string()]).nullish();
const meta = {
  range: z.string().optional(),
  last_updated: z.number().optional(),
  from_ts: z.number().optional(),
  to_ts: z.number().optional(),
};

// The last answer that had data, per stat, kept on the volume: when
// ListenBrainz later answers "not computed yet" (it recomputes in
// batches and sometimes drops a range for days) or fails, the card shows
// that answer with its date instead of an empty state.
const lastGood = createJsonKv("lb-stats.json");
const LAST_GOOD_SECONDS = 60 * 24 * 60 * 60;

interface StatOptions<T> {
  isEmpty?: (data: T) => boolean;
  notFound?: "none" | "error";
}

async function stat<P, T>(
  user: string,
  path: string,
  schema: z.ZodType<P>,
  pick: (parsed: P) => { data: T; lastUpdated?: number | null },
  opts: StatOptions<T> = {},
): Promise<StatResult<T>> {
  const key = `${user}:${path}`;
  const live = ask(key, `/stats/user/${encodeURIComponent(user)}/${path}`, schema, pick, opts);
  if (await settlesWithin(live, PATIENCE_MS)) {
    const result = await live;
    if (result.status === "ok" || result.status === "none") return result;
  }
  return (await recall<T>(key)) ?? live;
}

/** The live answer, kept on the volume when it has data. Never throws. */
async function ask<P, T>(
  key: string,
  path: string,
  schema: z.ZodType<P>,
  pick: (parsed: P) => { data: T; lastUpdated?: number | null },
  opts: StatOptions<T>,
): Promise<StatResult<T>> {
  try {
    const parsed = await lbFetch(path, schema, {
      revalidate: HOUR,
      // This module keeps its own last answer with data, dated, which
      // also covers "not computed yet": no second copy.
      stale: false,
    });
    const { data, lastUpdated } = pick(parsed);
    const result = statOk(data, lastUpdated, opts.isEmpty);
    if (result.status === "ok") {
      void lastGood
        .set(key, JSON.stringify({ data: result.data, lastUpdated: result.lastUpdated, savedAt: Math.floor(Date.now() / 1000) }), { ex: LAST_GOOD_SECONDS })
        .catch(() => {});
    }
    return result;
  } catch (err) {
    return statFromError<T>(err, { notFound: opts.notFound });
  }
}

/** The last answer that had data, if there is one. Never throws. */
async function recall<T>(key: string): Promise<StatResult<T> | null> {
  try {
    const kept = await lastGood.get(key);
    if (!kept) return null;
    const { data, lastUpdated, savedAt } = JSON.parse(kept) as {
      data: T;
      lastUpdated: number | null;
      savedAt?: number;
    };
    // Stats without a date (genres) show when they were last seen, so
    // the card never passes an old answer off as fresh.
    return { status: "ok", data, lastUpdated: lastUpdated ?? savedAt ?? null };
  } catch {
    return null; // Unreadable entry: the live answer is all there is.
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

