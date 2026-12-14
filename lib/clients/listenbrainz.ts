import "server-only";
import { fetchWithTimeout } from "@/lib/fetch-timeout";
import { dedupeListens, rawListenFields } from "@/lib/listen-dedupe";

import { z } from "zod";

const LB_BASE = "https://api.listenbrainz.org/1";
const LB_LABS_BASE = "https://labs.api.listenbrainz.org";

// Hard ceiling on a single LB HTTP round-trip. LB usually answers in
// <2s but can leave a connection open indefinitely on some endpoints
// (observed: a release-group listener-stats request that never
// returned, which wedged the /release-group render's Suspense
// boundary and hung the whole page stream — curl saw a 30s+ partial
// response; the browser sat on its skeleton). Without an abort, a hung
// LB call blocks the React stream forever. AbortSignal.timeout turns
// the hang into a thrown error the callers' `.catch` already handles,
// so the affected section degrades to empty instead of hanging the
// page. Mirrors mbFetch's MB_FETCH_TIMEOUT_MS.
const LB_FETCH_TIMEOUT_MS = 10000;

export class ListenBrainzError extends Error {
  // Next.js preserves `digest` across the server→client error boundary
  // even in production (where the message is sanitized), so we tag
  // 429 / 503 responses with a known string and let
  // `app/(app)/error.tsx` show a rate-limit-specific page instead of
  // the generic fallback. Mirrors the MusicBrainzError pattern.
  digest?: string;
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
    if (status === 429 || status === 503) {
      this.digest = "LB_RATE_LIMITED";
    }
  }
}

export const cacheTagsLB = {
  userListens: (name: string) => `lb:user:${name}:listens`,
  userStats: (name: string) => `lb:user:${name}:stats`,
  user: (name: string) => `lb:user:${name}`,
  recording: (mbid: string) => `lb:recording:${mbid}`,
};

interface FetchOptions {
  /** Seconds — default 60. Pass 0 to disable caching. */
  revalidate?: number;
  tags?: string[];
  /**
   * Bypass the Next data cache entirely. Used by live polling routes
   * (recent-listens, playing-now) where stale-from-cache defeats the
   * point of polling.
   */
  noStore?: boolean;
}

export async function lbFetch<T>(
  path: string,
  schema: z.ZodSchema<T>,
  opts: FetchOptions = {},
): Promise<T> {
  const url = `${LB_BASE}${path}`;
  // Reads are always anonymous: the owner's token is only ever sent by
  // the write helpers below, so every response is safe to share.
  const noStore = opts.noStore === true;
  const headers: Record<string, string> = {
    "User-Agent": USER_AGENT,
    Accept: "application/json",
  };
  let res: Response;
  try {
    res = await fetchWithTimeout(url, {
      headers,
      signal: AbortSignal.timeout(LB_FETCH_TIMEOUT_MS),
      cache: noStore ? "no-store" : undefined,
      next: noStore
        ? undefined
        : {
            revalidate: opts.revalidate ?? 60,
            tags: opts.tags,
          },
    });
  } catch (e) {
    // AbortSignal.timeout fires a TimeoutError DOMException; network
    // failures throw TypeError. Normalize both into a ListenBrainzError
    // so a hung/failed LB call surfaces as a thrown error the caller's
    // `.catch` handles — never an indefinitely pending fetch that
    // wedges the React stream.
    const aborted = e instanceof DOMException && e.name === "TimeoutError";
    throw new ListenBrainzError(
      aborted ? 504 : 503,
      aborted
        ? `LB timeout after ${LB_FETCH_TIMEOUT_MS}ms: ${path}`
        : `LB fetch failed: ${e instanceof Error ? e.message : String(e)}`,
    );
  }

  if (!res.ok) {
    const body = await res.text().catch(() => "");
    throw new ListenBrainzError(res.status, `LB ${res.status}: ${body.slice(0, 200)}`);
  }

  // 204 = "statistics not calculated yet": no body to parse. Surface it
  // as a typed error so callers can show the "still computing" state
  // instead of failing on an empty JSON body.
  if (res.status === 204) {
    throw new ListenBrainzError(204, `LB 204 (not calculated yet): ${path}`);
  }

  const json = await res.json();
  return schema.parse(json);
}

const ListenSchema = z.object({
  listened_at: z.number(),
  user_name: z.string().optional(),
  // Needed to address a listen for deletion. Also mirrored in
  // additional_info by ListenBrainz.
  recording_msid: z.string().optional(),
  track_metadata: z.object({
    track_name: z.string(),
    artist_name: z.string(),
    release_name: z.string().nullish(),
    additional_info: z
      .object({
        recording_mbid: z.string().nullish(),
        release_mbid: z.string().nullish(),
        release_group_mbid: z.string().nullish(),
        artist_mbids: z.array(z.string()).nullish(),
        duration_ms: z.number().optional(),
        spotify_id: z.string().nullish(),
        // Exact recording identifier, when the scrobbling client knows
        // it (streaming services ship it for free). Lets the row link
        // to the exact recording via the ISRC resolver when LB's mapper
        // gave no recording_mbid — see `recordingHref({ isrc })`.
        isrc: z.string().nullish(),
        // Streamed-from source, enriched by Parachord ≥ v0.9.4.
        // `origin_url` is the URL actually played; `music_service` is
        // its canonical host (e.g. "spotify.com"); `music_service_name`
        // is the human label (e.g. "Spotify"). See `deriveListenSource`.
        origin_url: z.string().nullish(),
        music_service: z.string().optional(),
        music_service_name: z.string().optional(),
      })
      .partial()
      .passthrough()
      .optional(),
    mbid_mapping: z
      .object({
        recording_mbid: z.string().nullish(),
        release_mbid: z.string().nullish(),
        artist_mbids: z.array(z.string()).nullish(),
        caa_id: z.union([z.number(), z.string()]).nullish(),
        caa_release_mbid: z.string().nullish(),
      })
      .partial()
      .passthrough()
      .optional(),
  }),
});

export type Listen = z.infer<typeof ListenSchema>;

const ListensResponseSchema = z.object({
  payload: z.object({
    count: z.number(),
    user_id: z.string().optional(),
    latest_listen_ts: z.number().optional(),
    oldest_listen_ts: z.number().optional(),
    listens: z.array(ListenSchema),
  }),
});

export async function getRecentListens(
  userName: string,
  opts: {
    count?: number;
    minTs?: number;
    maxTs?: number;
    /** Skip the Next data cache — for client-polled live views. */
    live?: boolean;
  } = {},
): Promise<Listen[]> {
  const params = new URLSearchParams();
  if (opts.count) params.set("count", String(opts.count));
  if (opts.minTs) params.set("min_ts", String(opts.minTs));
  if (opts.maxTs) params.set("max_ts", String(opts.maxTs));
  const qs = params.toString();
  const path = `/user/${encodeURIComponent(userName)}/listens${qs ? `?${qs}` : ""}`;

  const result = await lbFetch(
    path,
    ListensResponseSchema,
    opts.live
      ? { noStore: true }
      : {
          revalidate: 60,
          tags: [cacheTagsLB.userListens(userName), cacheTagsLB.user(userName)],
        },
  );
  // The same play submitted by two sources (direct scrobble + Last.fm
  // importer) shows once. See lib/listen-dedupe.ts.
  return dedupeListens(result.payload.listens.map(cleanListenInPlace), rawListenFields);
}

/**
 * One raw page of the history for the full-history cache
 * (`lib/listen-history.ts`): up to 1,000 listens strictly older than
 * `maxTs`, newest first. Always bypasses the Next data cache; the
 * history file is the cache.
 */
export async function getListensPage(
  userName: string,
  opts: { maxTs?: number; count?: number } = {},
): Promise<Listen[]> {
  const params = new URLSearchParams({ count: String(opts.count ?? 1000) });
  if (opts.maxTs) params.set("max_ts", String(opts.maxTs));
  const result = await lbFetch(
    `/user/${encodeURIComponent(userName)}/listens?${params}`,
    ListensResponseSchema,
    { noStore: true },
  );
  return result.payload.listens.map(cleanListenInPlace);
}

/**
 * Some scrobble clients write JS-string-literal-escaped values into
 * track / artist / release fields ("Where We Fall We\\'ll Lie" with a
 * literal backslash + apostrophe). LB stores the bytes verbatim and
 * the API returns them unchanged, so they reach our UI as `We\'ll`.
 *
 * Strip the two escapes that are unambiguously wrong in a display
 * string: `\\'` → `'` and `\\"` → `"`. We deliberately don't touch
 * `\\\\` → `\\` because a literal backslash in a title is conceivable
 * (file-name-derived titles, weird mixtape track names) and we
 * haven't seen evidence of that leaking yet.
 */
function cleanLbText(s: string): string;
function cleanLbText(s: string | null | undefined): string | null | undefined;
function cleanLbText(s: string | null | undefined) {
  if (typeof s !== "string") return s;
  return s.replace(/\\(['"])/g, "$1");
}

function cleanListenInPlace<T extends Listen | PlayingNowListen>(l: T): T {
  const m = l.track_metadata;
  m.track_name = cleanLbText(m.track_name);
  m.artist_name = cleanLbText(m.artist_name);
  if (m.release_name) m.release_name = cleanLbText(m.release_name);
  return l;
}

// LB's /playing-now response omits `listened_at` for the currently-
// playing item (it isn't a finalised scrobble yet) and adds a
// `playing_now: true` flag. Reuse ListenSchema's track_metadata but
// make listened_at optional and accept the extra flag.
const PlayingNowListenSchema = ListenSchema.extend({
  listened_at: z.number().optional(),
  playing_now: z.boolean().optional(),
});

export type PlayingNowListen = z.infer<typeof PlayingNowListenSchema>;

const PlayingNowResponseSchema = z.object({
  payload: z.object({
    count: z.number(),
    user_id: z.string().optional(),
    listens: z.array(PlayingNowListenSchema),
    playing_now: z.boolean().optional(),
  }),
});

export async function getPlayingNow(
  userName: string,
  opts: { live?: boolean } = {},
): Promise<PlayingNowListen | null> {
  try {
    const result = await lbFetch(
      `/user/${encodeURIComponent(userName)}/playing-now`,
      PlayingNowResponseSchema,
      opts.live
        ? { noStore: true }
        : { revalidate: 30, tags: [cacheTagsLB.user(userName)] },
    );
    const listen = result.payload.listens[0];
    return listen ? cleanListenInPlace(listen) : null;
  } catch (err) {
    if (err instanceof ListenBrainzError && err.status === 404) return null;
    throw err;
  }
}

const TopRecordingForArtistSchema = z.object({
  recording_mbid: z.string(),
  recording_name: z.string(),
  artist_name: z.string(),
  artist_mbids: z.array(z.string()).nullish(),
  release_name: z.string().nullish(),
  release_mbid: z.string().nullish(),
  caa_id: z.union([z.number(), z.string()]).nullish(),
  caa_release_mbid: z.string().nullish(),
  total_listen_count: z.number().optional(),
  total_user_count: z.number().optional(),
});

export type TopRecording = z.infer<typeof TopRecordingForArtistSchema>;

export async function getTopRecordingsForArtist(
  artistMbid: string,
): Promise<TopRecording[]> {
  try {
    const result = await lbFetch(
      `/popularity/top-recordings-for-artist/${encodeURIComponent(artistMbid)}`,
      z.array(TopRecordingForArtistSchema),
      { revalidate: 60 * 60 * 6 },
    );
    return result;
  } catch {
    return [];
  }
}

const RecordingMetadataEntrySchema = z.object({
  artist: z
    .object({
      artist_credit_id: z.number().optional(),
      name: z.string().optional(),
      artists: z
        .array(
          z
            .object({
              artist_mbid: z.string(),
              name: z.string(),
              join_phrase: z.string().optional(),
            })
            .partial()
            .passthrough(),
        )
        .optional(),
    })
    .partial()
    .passthrough()
    .optional(),
  recording: z
    .object({
      name: z.string().optional(),
      length: z.number().optional(),
      first_release_date: z.string().optional(),
    })
    .partial()
    .passthrough()
    .optional(),
  release: z
    .object({
      name: z.string().optional(),
      mbid: z.string().optional(),
      caa_id: z.union([z.number(), z.string()]).nullish(),
      caa_release_mbid: z.string().nullish(),
      release_group_mbid: z.string().nullish(),
    })
    .partial()
    .passthrough()
    .optional(),
});

export type RecordingMetadata = z.infer<typeof RecordingMetadataEntrySchema>;

export async function getRecordingMetadata(
  recordingMbids: string[],
): Promise<Map<string, RecordingMetadata>> {
  const out = new Map<string, RecordingMetadata>();
  if (recordingMbids.length === 0) return out;
  const chunks: string[][] = [];
  for (let i = 0; i < recordingMbids.length; i += 50) {
    chunks.push(recordingMbids.slice(i, i + 50));
  }
  await Promise.all(
    chunks.map(async (chunk) => {
      try {
        // LB's `inc` param expects a literal `+` between values. URLSearchParams
        // would encode it as %2B, which the API rejects with a 400 ("invalid
        // inc argument 'artist+release'"). Build the query string by hand so
        // the plus survives.
        const mbids = encodeURIComponent(chunk.join(","));
        const url = `${LB_BASE}/metadata/recording/?recording_mbids=${mbids}&inc=artist+release`;
        const res = await fetchWithTimeout(url, {
          headers: {
            "User-Agent": USER_AGENT,
            Accept: "application/json",
          },
          next: {
            revalidate: 60 * 60 * 6,
            tags: ["lb:metadata:recording"],
          },
        });
        if (!res.ok) return;
        const json = (await res.json()) as Record<string, unknown>;
        for (const [mbid, raw] of Object.entries(json)) {
          const parsed = RecordingMetadataEntrySchema.safeParse(raw);
          if (parsed.success) out.set(mbid, parsed.data);
        }
      } catch {
        // Best-effort — leave the chunk un-enriched.
      }
    }),
  );
  return out;
}

// ─── User stats ─────────────────────────────────────────────────────

export {
  STAT_RANGES,
  type StatRange,
} from "@/lib/types/stat-range";
import type { StatRange } from "@/lib/types/stat-range";
import { USER_AGENT } from "@/lib/user-agent";

const StatTopArtistsSchema = z.object({
  payload: z.object({
    artists: z.array(
      z.object({
        artist_name: z.string(),
        artist_mbid: z.string().nullish(),
        listen_count: z.number(),
      }),
    ),
    count: z.number().optional(),
    range: z.string(),
    last_updated: z.number().optional(),
    total_artist_count: z.number().optional(),
    from_ts: z.number().optional(),
    to_ts: z.number().optional(),
  }),
});

export async function getUserTopArtists(
  name: string,
  range: StatRange = "all_time",
  count = 25,
) {
  try {
    const params = new URLSearchParams({ range, count: String(count) });
    const result = await lbFetch(
      `/stats/user/${encodeURIComponent(name)}/artists?${params}`,
      StatTopArtistsSchema,
      { revalidate: 60 * 60, tags: [cacheTagsLB.userStats(name)] },
    );
    return result.payload.artists;
  } catch (err) {
    if (err instanceof ListenBrainzError && err.status === 204) return [];
    throw err;
  }
}

/**
 * Cheap fetch for "how many distinct artists has this user ever
 * listened to" without pulling the full top-artists list. LB's
 * top-artists response includes a `total_artist_count` field
 * alongside the (paginated) array — request count=1 to keep the
 * payload tiny and read just that number.
 *
 * Used by the listener-milestones chip to render an exact count
 * instead of the previous ">500 artists" floor (which was a
 * workaround for capping `getUserTopArtists` at 500 rows and
 * reading `.length`). See issue #61.
 *
 * Returns `null` when LB doesn't include the field (older
 * deployments) so callers can fall back to a less-precise chip.
 */
export async function getUserDistinctArtistCount(
  name: string,
  range: StatRange = "all_time",
): Promise<number | null> {
  try {
    const params = new URLSearchParams({ range, count: "1" });
    const result = await lbFetch(
      `/stats/user/${encodeURIComponent(name)}/artists?${params}`,
      StatTopArtistsSchema,
      { revalidate: 60 * 60, tags: [cacheTagsLB.userStats(name)] },
    );
    return result.payload.total_artist_count ?? null;
  } catch (err) {
    if (err instanceof ListenBrainzError && err.status === 204) return 0;
    return null;
  }
}

const ListenCountSchema = z.object({
  payload: z.object({
    count: z.number(),
  }),
});

/**
 * Live lifetime listen count — LB's real-time counter, the exact
 * number the ListenBrainz website shows on a profile. Unlike the
 * `/stats/user/*` endpoints (which LB batch-recomputes on a schedule
 * and therefore trail real time by the rollup delay), this ticks up
 * the moment a scrobble lands. Used by the total-plays milestone so
 * the chip matches the website instead of lagging it.
 *
 * Not under `/stats`, so it needs no `range`. Short revalidate since
 * it's live data; returns null on outage so callers can fall back to
 * the slower bucket sum.
 */
export async function getUserListenCount(
  name: string,
): Promise<number | null> {
  try {
    const result = await lbFetch(
      `/user/${encodeURIComponent(name)}/listen-count`,
      ListenCountSchema,
      { revalidate: 60 * 5, tags: [cacheTagsLB.userStats(name)] },
    );
    return result.payload.count;
  } catch (err) {
    if (err instanceof ListenBrainzError && err.status === 204) return 0;
    return null;
  }
}

const StatTopReleaseGroupsSchema = z.object({
  payload: z.object({
    release_groups: z.array(
      z.object({
        release_group_name: z.string(),
        release_group_mbid: z.string().nullish(),
        artist_name: z.string(),
        artist_mbids: z.array(z.string()).nullish(),
        listen_count: z.number(),
        caa_id: z.union([z.number(), z.string()]).nullish(),
        caa_release_mbid: z.string().nullish(),
      }),
    ),
    count: z.number().optional(),
    range: z.string(),
    total_release_group_count: z.number().optional(),
  }),
});

export async function getUserTopReleaseGroups(
  name: string,
  range: StatRange = "all_time",
  count = 24,
) {
  try {
    const params = new URLSearchParams({ range, count: String(count) });
    const result = await lbFetch(
      `/stats/user/${encodeURIComponent(name)}/release-groups?${params}`,
      StatTopReleaseGroupsSchema,
      { revalidate: 60 * 60, tags: [cacheTagsLB.userStats(name)] },
    );
    return result.payload.release_groups;
  } catch (err) {
    if (err instanceof ListenBrainzError && err.status === 204) return [];
    throw err;
  }
}

const StatTopRecordingsSchema = z.object({
  payload: z.object({
    recordings: z.array(
      z.object({
        track_name: z.string(),
        recording_mbid: z.string().nullish(),
        artist_name: z.string(),
        artist_mbids: z.array(z.string()).nullish(),
        release_name: z.string().nullish(),
        release_mbid: z.string().nullish(),
        listen_count: z.number(),
        caa_id: z.union([z.number(), z.string()]).nullish(),
        caa_release_mbid: z.string().nullish(),
      }),
    ),
    count: z.number().optional(),
    range: z.string(),
    total_recording_count: z.number().optional(),
  }),
});

export async function getUserTopRecordings(
  name: string,
  range: StatRange = "all_time",
  count = 25,
) {
  try {
    const params = new URLSearchParams({ range, count: String(count) });
    const result = await lbFetch(
      `/stats/user/${encodeURIComponent(name)}/recordings?${params}`,
      StatTopRecordingsSchema,
      { revalidate: 60 * 60, tags: [cacheTagsLB.userStats(name)] },
    );
    return result.payload.recordings;
  } catch (err) {
    if (err instanceof ListenBrainzError && err.status === 204) return [];
    throw err;
  }
}

const ListeningActivitySchema = z.object({
  payload: z.object({
    listening_activity: z.array(
      z.object({
        from_ts: z.number(),
        to_ts: z.number(),
        listen_count: z.number(),
        time_range: z.string(),
      }),
    ),
    range: z.string(),
    last_updated: z.number().optional(),
  }),
});

export async function getListeningActivity(
  name: string,
  range: StatRange = "year",
) {
  try {
    const result = await lbFetch(
      `/stats/user/${encodeURIComponent(name)}/listening-activity?range=${range}`,
      ListeningActivitySchema,
      { revalidate: 60 * 60, tags: [cacheTagsLB.userStats(name)] },
    );
    return result.payload.listening_activity;
  } catch (err) {
    if (err instanceof ListenBrainzError && err.status === 204) return [];
    throw err;
  }
}

const DailyActivitySchema = z.object({
  payload: z.object({
    daily_activity: z.record(
      z.string(),
      z.array(
        z.object({
          hour: z.number(),
          listen_count: z.number(),
        }),
      ),
    ),
    range: z.string(),
    last_updated: z.number().optional(),
    from_ts: z.number().optional(),
    to_ts: z.number().optional(),
  }),
});

export async function getDailyActivity(
  name: string,
  range: StatRange = "all_time",
) {
  try {
    const result = await lbFetch(
      `/stats/user/${encodeURIComponent(name)}/daily-activity?range=${range}`,
      DailyActivitySchema,
      { revalidate: 60 * 60, tags: [cacheTagsLB.userStats(name)] },
    );
    return result.payload.daily_activity;
  } catch (err) {
    if (err instanceof ListenBrainzError && err.status === 204) return {};
    throw err;
  }
}

const ReleaseGroupListenersSchema = z.object({
  payload: z.object({
    release_group_mbid: z.string(),
    release_group_name: z.string().optional(),
    artist_name: z.string().optional(),
    artist_mbids: z.array(z.string()).nullish(),
    total_listen_count: z.number().optional(),
    total_user_count: z.number().optional(),
    listeners: z
      .array(z.object({ user_name: z.string(), listen_count: z.number() }))
      .optional(),
  }),
});

export type ReleaseGroupListeners = z.infer<typeof ReleaseGroupListenersSchema>["payload"];

export async function getReleaseGroupListeners(
  mbid: string,
): Promise<ReleaseGroupListeners | null> {
  try {
    const result = await lbFetch(
      `/stats/release-group/${encodeURIComponent(mbid)}/listeners`,
      ReleaseGroupListenersSchema,
      { revalidate: 60 * 60 * 6 },
    );
    return result.payload;
  } catch (err) {
    if (err instanceof ListenBrainzError && (err.status === 204 || err.status === 404)) {
      return null;
    }
    throw err;
  }
}

// LB doesn't expose a single-recording listener-count GET; the only
// path is the POST batch popularity endpoint that takes an array of
// recording mbids and returns aggregate listen / user counts.

const RecordingPopularityResponseSchema = z.array(
  z
    .object({
      recording_mbid: z.string(),
      total_listen_count: z.number().optional(),
      total_user_count: z.number().optional(),
    })
    .passthrough(),
);

export interface RecordingPopularity {
  totalListenCount: number;
  totalUserCount: number;
}

export async function getRecordingPopularity(
  mbid: string,
): Promise<RecordingPopularity | null> {
  try {
    const url = `${LB_BASE}/popularity/recording`;
    const res = await fetchWithTimeout(url, {
      method: "POST",
      headers: {
        "User-Agent": USER_AGENT,
        Accept: "application/json",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ recording_mbids: [mbid] }),
      next: {
        revalidate: 60 * 60 * 6,
        tags: [cacheTagsLB.recording(mbid)],
      },
    });
    if (!res.ok) return null;
    const json = await res.json();
    const parsed = RecordingPopularityResponseSchema.safeParse(json);
    if (!parsed.success || parsed.data.length === 0) return null;
    const item = parsed.data[0];
    return {
      totalListenCount: item.total_listen_count ?? 0,
      totalUserCount: item.total_user_count ?? 0,
    };
  } catch {
    return null;
  }
}

const ArtistListenersSchema = z.object({
  payload: z.object({
    artist_mbid: z.string(),
    artist_name: z.string().optional(),
    total_listen_count: z.number().optional(),
    total_user_count: z.number().optional(),
    listeners: z
      .array(z.object({ user_name: z.string(), listen_count: z.number() }))
      .optional(),
  }),
});

export type ArtistListeners = z.infer<typeof ArtistListenersSchema>["payload"];

export interface LbRadioTrack {
  title: string;
  artistName: string;
  artistMbid: string | null;
  recordingMbid: string | null;
  releaseMbid: string | null;
  releaseName: string | null;
  durationMs: number | null;
  caaId: number | string | null;
  caaReleaseMbid: string | null;
}

// ─── Similar artists (LB Labs) ──────────────────────────────────────

const SIMILAR_ARTISTS_ALGORITHM =
  "session_based_days_7500_session_300_contribution_3_threshold_10_limit_100_filter_True_skip_30";

const SimilarArtistSchema = z.object({
  artist_mbid: z.string(),
  name: z.string(),
  comment: z.string().nullish(),
  type: z.string().nullish(),
  score: z.number(),
  reference_mbid: z.string().nullish(),
});

export type SimilarArtist = z.infer<typeof SimilarArtistSchema>;

export async function getSimilarArtists(
  mbid: string,
  limit = 12,
): Promise<SimilarArtist[]> {
  try {
    const res = await fetchWithTimeout(`${LB_LABS_BASE}/similar-artists/json`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "User-Agent": USER_AGENT,
        Accept: "application/json",
      },
      body: JSON.stringify([
        { artist_mbids: [mbid], algorithm: SIMILAR_ARTISTS_ALGORITHM },
      ]),
      next: {
        revalidate: 60 * 60 * 24,
        tags: [`lb:similar-artists:${mbid}`],
      },
    });
    if (!res.ok) return [];
    const json = await res.json();
    if (!Array.isArray(json)) return [];
    const parsed = z.array(SimilarArtistSchema).safeParse(json);
    if (!parsed.success) return [];
    // LB returns the seed artist first sometimes — filter it
    return parsed.data
      .filter((a) => a.artist_mbid !== mbid)
      .slice(0, limit);
  } catch {
    return [];
  }
}

export async function getArtistListeners(
  mbid: string,
): Promise<ArtistListeners | null> {
  try {
    const result = await lbFetch(
      `/stats/artist/${encodeURIComponent(mbid)}/listeners`,
      ArtistListenersSchema,
      { revalidate: 60 * 60 * 6 },
    );
    return result.payload;
  } catch (err) {
    if (err instanceof ListenBrainzError && (err.status === 204 || err.status === 404)) {
      return null;
    }
    throw err;
  }
}

// ─── User feedback (loves / hates) ──────────────────────────────────

const FeedbackItemSchema = z
  .object({
    created: z.number(),
    /**
     * Loved tracks predate LB's MB-mapping work; older entries carry a
     * `recording_msid` (LB's internal id) but no `recording_mbid`.
     * Enriched lookups via `/metadata/recording/` only work for entries
     * with an MBID, so older loves render as plain text via the
     * track_metadata fallback when present.
     */
    recording_mbid: z.string().nullish(),
    recording_msid: z.string().nullish(),
    score: z.number(),
    track_metadata: ListenSchema.shape.track_metadata.nullish(),
  })
  .passthrough();

const FeedbackResponseSchema = z.object({
  count: z.number().optional(),
  total_count: z.number().optional(),
  feedback: z.array(FeedbackItemSchema),
});

export type FeedbackItem = z.infer<typeof FeedbackItemSchema>;

/**
 * Fetch a user's loved (`score=1`) or hated (`score=-1`) recordings
 * from LB. Public endpoint; no auth needed. Cached briefly so
 * profile-page revisits stay snappy without hiding fresh loves.
 */
export async function getUserFeedback(
  userName: string,
  opts: { score?: 1 | -1; count?: number; offset?: number } = {},
): Promise<FeedbackItem[]> {
  try {
    return (await getUserFeedbackPage(userName, opts)).feedback;
  } catch {
    return [];
  }
}

/**
 * Same as `getUserFeedback`, with the total count, and throwing on
 * failure so callers can tell "no loves" from "ListenBrainz is down".
 */
export async function getUserFeedbackPage(
  userName: string,
  opts: { score?: 1 | -1; count?: number; offset?: number } = {},
): Promise<{ feedback: FeedbackItem[]; total: number }> {
  const params = new URLSearchParams();
  params.set("score", String(opts.score ?? 1));
  params.set("count", String(opts.count ?? 50));
  if (opts.offset) params.set("offset", String(opts.offset));
  const result = await lbFetch(
    `/feedback/user/${encodeURIComponent(userName)}/get-feedback?${params}`,
    FeedbackResponseSchema,
    {
      revalidate: 60 * 5,
      tags: [`lb:user:${userName}:feedback`, cacheTagsLB.user(userName)],
    },
  );
  return {
    feedback: result.feedback,
    total: result.total_count ?? result.feedback.length,
  };
}

/**
 * Set of recording MBIDs the user has loved (score=1). Optimized for
 * the track-actions menu, which checks "is this loved?" hundreds of
 * times per render and wants O(1) membership. Drops feedback rows
 * without a recording_mbid (older MSID-only entries) — the action
 * menu can't act on them anyway since the LB write API requires an
 * MBID.
 */
export async function getUserLovedRecordings(
  username: string,
): Promise<Set<string>> {
  const params = new URLSearchParams({ score: "1", count: "1000" });
  try {
    const result = await lbFetch(
      `/feedback/user/${encodeURIComponent(username)}/get-feedback?${params}`,
      FeedbackResponseSchema,
      {
        revalidate: 60,
        tags: [`lb:user:${username}:loved`, cacheTagsLB.user(username)],
      },
    );
    const out = new Set<string>();
    for (const f of result.feedback) {
      if (f.recording_mbid) out.add(f.recording_mbid);
    }
    return out;
  } catch {
    return new Set();
  }
}

// ─── Write helper ───────────────────────────────────────────────────

/**
 * Shared POST wrapper for LB write endpoints. Throws ListenBrainzError
 * on non-2xx with the response body included for debugging — callers
 * (typically server actions) should catch and surface the message.
 */
async function lbPost(path: string, token: string, body: unknown): Promise<void> {
  const res = await fetchWithTimeout(`${LB_BASE}${path}`, {
    method: "POST",
    headers: {
      Authorization: `Token ${token}`,
      "Content-Type": "application/json",
      "User-Agent": USER_AGENT,
      Accept: "application/json",
    },
    body: JSON.stringify(body),
    cache: "no-store",
  });
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    throw new ListenBrainzError(
      res.status,
      `LB ${res.status} on ${path}: ${text.slice(0, 300)}`,
    );
  }
}

// ─── Recording feedback (love / hate / clear) ───────────────────────

/**
 * Submit a love (`1`), hate (`-1`), or clear (`0`) for a recording.
 * Idempotent on LB's side — re-sending the same score is a no-op.
 */
export async function submitFeedback(
  token: string,
  recordingMbid: string,
  score: 0 | 1 | -1,
): Promise<void> {
  await lbPost("/feedback/recording-feedback", token, {
    recording_mbid: recordingMbid,
    score,
  });
}

// ─── Delete a listen ────────────────────────────────────────────────

/**
 * Remove a single listen from the user's history. LB keys deletes by
 * `(recording_msid, listened_at)` — the row's MBID isn't enough since
 * the same recording can have many listens. Caller must own the listen.
 */
export async function deleteListen(
  token: string,
  recordingMsid: string,
  listenedAt: number,
): Promise<void> {
  await lbPost("/delete-listen", token, {
    recording_msid: recordingMsid,
    listened_at: listenedAt,
  });
}

const ValidateTokenSchema = z.object({
  valid: z.boolean(),
  user_name: z.string().optional(),
});

export type LbTokenCheck =
  | { status: "valid"; userName: string }
  | { status: "invalid" }
  | { status: "unreachable" };

/**
 * Ask ListenBrainz who a user token belongs to (`GET /1/validate-token`).
 * Used by the token sign-in and the setup wizard. Never cached, never
 * logged; "unreachable" covers timeouts and 5xx so the UI can tell
 * "wrong token" from "ListenBrainz is down".
 */
export async function validateLbToken(token: string): Promise<LbTokenCheck> {
  try {
    const res = await fetchWithTimeout(`${LB_BASE}/validate-token`, {
      headers: { Authorization: `Token ${token}` },
      cache: "no-store",
    });
    if (res.status === 400 || res.status === 401) return { status: "invalid" };
    if (!res.ok) return { status: "unreachable" };
    const parsed = ValidateTokenSchema.safeParse(await res.json());
    if (!parsed.success) return { status: "unreachable" };
    const name = parsed.data.user_name?.trim();
    return parsed.data.valid && name ? { status: "valid", userName: name } : { status: "invalid" };
  } catch {
    return { status: "unreachable" };
  }
}
