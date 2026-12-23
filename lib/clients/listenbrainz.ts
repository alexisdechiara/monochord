import "server-only";

import { z } from "zod";

import { currentLane } from "@/lib/background-work";
import { createJsonKv, type JsonKv } from "@/lib/json-kv";
import { keyedLookup } from "@/lib/keyed-lookup";
import { createLastGood, type LastGood } from "@/lib/last-good";
import { dedupeListens, rawListenFields } from "@/lib/listen-dedupe";
import type { Lane } from "@/lib/rate-queue";
import { settlesWithin } from "@/lib/settles-within";
import { createSwrCache, type SwrCache } from "@/lib/swr-cache";
import { listenBrainzDigest, reasonForKind } from "@/lib/upstream-error";
import { failureOf, type UpstreamFailure, type UpstreamFailureKind } from "@/lib/upstream-failure";
import { createUpstreamGate, type UpstreamGate } from "@/lib/upstream-gate";
import { upstreamJournal } from "@/lib/upstream-journal";
import { upstreamCall, type RetryPolicy } from "@/lib/upstream-request";
import { USER_AGENT } from "@/lib/user-agent";
import { apiBaseUrl } from "@/lib/api-base-url";

/**
 * Where the ListenBrainz API lives. `LISTENBRAINZ_API_URL` (and
 * `LISTENBRAINZ_LABS_API_URL`) point Monochord at another server: a
 * self-hosted ListenBrainz, or a local stand-in when testing how the
 * site behaves when the API misbehaves. Read at call time, so one
 * Docker image serves any setup.
 */
const apiBase = () => `${apiBaseUrl(process.env.LISTENBRAINZ_API_URL, "https://api.listenbrainz.org")}/1`;
const labsBase = () => apiBaseUrl(process.env.LISTENBRAINZ_LABS_API_URL, "https://labs.api.listenbrainz.org");

// How long a caller waits, at most, for one ListenBrainz answer: the
// wait for a free slot, the HTTP call and a possible second try all
// fit in the budget. ListenBrainz usually answers in under two seconds
// but can leave a connection open indefinitely (observed: a
// release-group listener-stats request that never returned and wedged
// the page stream on its skeleton). The deadline turns that hang into
// a thrown error the callers already handle, so the affected section
// degrades instead of hanging the page. Background jobs, which nobody
// is watching, wait longer than a page does.
const LIMITS: Record<Lane, { budgetMs: number; attemptMs: number }> = {
  foreground: { budgetMs: 12_000, attemptMs: 8_000 },
  background: { budgetMs: 30_000, attemptMs: 20_000 },
};

/**
 * How long a page waits for a new answer when it has an older one to
 * show. Past that a slow ListenBrainz is treated like one that is down:
 * the older answer is shown and the call carries on, for the next page.
 */
export const PATIENCE_MS = 1_500;

/** The HTTP status older callers look at, for failures that have none. */
function statusOf(failure: UpstreamFailure): number {
  const fallback: Record<UpstreamFailureKind, number> = {
    network: 503,
    timeout: 504,
    rateLimited: 429,
    server: 502,
    invalid: 502,
    rejected: 400,
  };
  return failure.kind === "invalid" || failure.status === null ? fallback[failure.kind] : failure.status;
}

export class ListenBrainzError extends Error {
  // Next.js preserves `digest` across the server→client error boundary
  // even in production (where the message is sanitized), so a failure
  // is tagged with its reason (`lib/upstream-error.ts`) and
  // `app/(app)/error.tsx` says what went wrong instead of showing the
  // generic page. Mirrors the MusicBrainzError pattern.
  digest?: string;
  /**
   * What actually went wrong (`lib/upstream-failure.ts`), when the call
   * failed. Absent for the two statuses that are answers: 204 (not
   * computed yet) and 404 (nothing by that name).
   */
  readonly failure?: UpstreamFailure;
  constructor(
    public status: number,
    message: string,
    failure?: UpstreamFailure,
  ) {
    super(message);
    this.name = "ListenBrainzError";
    this.failure = failure;
    if (failure) this.digest = listenBrainzDigest(reasonForKind(failure.kind));
  }
  /**
   * Next bundles this module more than once and the copies share one
   * cache (see `runtime()`): an error made by one copy can reach a
   * caller of another. Recognised by name, so `instanceof` holds for all.
   */
  static [Symbol.hasInstance](value: unknown): value is ListenBrainzError {
    return value instanceof Error && value.name === "ListenBrainzError";
  }
}

// ─── Runtime: gates, memory cache, last good answers ────────────────
//
// Every HTTP call below goes through `send()`: a gate per host (a few
// calls at a time, the rate limit ListenBrainz announces, a pause when
// it is down), one more try when it can help, and the real reason of a
// failure kept in the journal (`lib/upstream-journal.ts`) for the
// status dialog. See `lib/upstream-request.ts`.
//
// Reads are cached here, not in Next's data cache: that cache keeps any
// 200, so an HTML error page sent with a 200 used to be served as
// "ListenBrainz data" for a whole hour. Instead:
//
// 1. a memory cache (`lib/swr-cache.ts`): fresh for the call's
//    `revalidate`, then served stale while one refresh runs;
// 2. the last good answer in the `kv` store `lb-responses`
//    (`lib/last-good.ts`), read when the call fails or takes more than
//    `PATIENCE_MS`, so an outage shows the numbers of an hour ago rather
//    than an error or a skeleton, and after a restart, to fill the
//    memory cache again: the first pages after a deploy don't wait for
//    ListenBrainz.
//
// The state lives on `globalThis`: Next bundles this module more than
// once (pages, route handlers), and they must share one gate.

type Host = "api" | "labs";

interface Runtime {
  gates: Record<Host, UpstreamGate>;
  cache: SwrCache;
  lastGood: LastGood | null;
  recordings: JsonKv | null;
}

const RUNTIME = Symbol.for("monochord.listenbrainz");

function runtime(): Runtime {
  const g = globalThis as unknown as Record<symbol, Runtime | undefined>;
  return (g[RUNTIME] ??= {
    gates: {
      api: createUpstreamGate({
        maxConcurrent: 4,
        backgroundSpacingMs: 1_000,
        maxWaiting: { foreground: 60, background: 40 },
        breakerThreshold: 5,
        breakerOpenMs: 15_000,
        breakerMaxMs: 120_000,
        foregroundRateWaitMs: 2_500,
      }),
      labs: createUpstreamGate({
        maxConcurrent: 2,
        backgroundSpacingMs: 1_000,
        maxWaiting: { foreground: 20, background: 40 },
        breakerThreshold: 5,
        breakerOpenMs: 15_000,
        breakerMaxMs: 120_000,
        foregroundRateWaitMs: 2_500,
      }),
    },
    // Bodies are kept as text: about 24 MB of them at most.
    cache: createSwrCache({
      maxEntries: 800,
      maxWeight: 24_000_000,
      weigh: (value) => (typeof value === "string" ? value.length : 0),
    }),
    lastGood: null,
    recordings: null,
  });
}

function lastGood(): LastGood {
  const rt = runtime();
  return (rt.lastGood ??= createLastGood({
    store: createJsonKv("lb-responses"),
    keepMs: 30 * 86_400_000,
    maxValueLength: 256_000,
  }));
}

interface Call {
  host: Host;
  method: "GET" | "POST";
  /** Path and query, after the API's base URL. */
  path: string;
  body?: unknown;
  /** The owner's token: only ever set by the write helpers and the token check. */
  token?: string;
  retry: RetryPolicy;
  /** Non-2xx statuses that are answers for this call (returned, not thrown). */
  answers?: readonly number[];
}

/** One HTTP call, through the gate. Throws `ListenBrainzError` carrying the failure. */
async function send<T>(call: Call, schema: z.ZodType<T>) {
  const lane = currentLane();
  const headers: Record<string, string> = { "User-Agent": USER_AGENT, Accept: "application/json" };
  if (call.body !== undefined) headers["Content-Type"] = "application/json";
  if (call.token) headers.Authorization = `Token ${call.token}`;
  try {
    return await upstreamCall(
      // eslint-disable-next-line no-restricted-globals -- upstreamCall() sets the timeout
      { fetch: (url, init) => fetch(url, init), gate: runtime().gates[call.host], journal: upstreamJournal },
      {
        service: "listenbrainz",
        method: call.method,
        url: `${call.host === "api" ? apiBase() : labsBase()}${call.path}`,
        headers,
        body: call.body === undefined ? undefined : JSON.stringify(call.body),
        lane,
        ...LIMITS[lane],
        retry: call.retry,
        answers: call.answers,
        shape: (json) => {
          const parsed = schema.safeParse(json);
          return parsed.success ? { ok: true, value: parsed.data } : { ok: false, issues: parsed.error.issues };
        },
      },
    );
  } catch (err) {
    const failure = failureOf(err);
    if (failure) throw new ListenBrainzError(statusOf(failure), failure.detail, failure);
    throw err;
  }
}

interface FetchOptions {
  /** Seconds an answer counts as fresh — default 60. */
  revalidate?: number;
  /**
   * Always ask ListenBrainz: no memory cache, no stale answer. Used by
   * live polling routes (recent-listens, playing-now) where a cached
   * answer defeats the point of polling.
   */
  noStore?: boolean;
  /**
   * False: when the call fails, fail, rather than give the last good
   * answer. For data that must not be shown old (what is playing now)
   * and for callers that keep their own last good value.
   */
  stale?: boolean;
}

/**
 * Options for lookups about the catalog (an artist's listeners, a
 * recording's popularity, similar artists): cached in memory only.
 * Crawlers walk thousands of such pages; keeping a last good answer on
 * disk for each would grow the database for numbers nobody misses
 * during an outage. The owner's own data is what gets kept.
 */
const CATALOG = (revalidate: number): FetchOptions => ({ revalidate, stale: false });

/** Fresh for `revalidate`, then served stale while refreshing for 10 times that (10 min to 24 h). */
function swrPolicy(revalidateSeconds: number) {
  const freshMs = Math.max(0, revalidateSeconds) * 1000;
  return { freshMs, staleMs: Math.min(Math.max(freshMs * 10, 600_000), 86_400_000) };
}

/** The last good answer for a call, if it still reads as what the caller expects. */
async function recallGood<T>(key: string, schema: z.ZodType<T>) {
  const kept = await lastGood().recall(key);
  if (typeof kept?.value !== "string") return null;
  try {
    return { text: kept.value, value: schema.parse(JSON.parse(kept.value)), savedAt: kept.savedAt };
  } catch {
    return null; // Stored by an older version: the shape has changed since.
  }
}

/**
 * A cached read. The body is cached as text and parsed for each reader,
 * so no two callers ever share (and mutate) the same objects.
 */
async function read<T>(call: Call, schema: z.ZodType<T>, opts: FetchOptions): Promise<T> {
  const key =
    `${call.method} ${call.host === "api" ? "" : `${call.host}:`}${call.path}` +
    (call.body === undefined ? "" : ` ${JSON.stringify(call.body)}`);
  const keepLastGood = !opts.noStore && opts.stale !== false;

  const load = async (): Promise<string> => {
    const answer = await send(call, schema);
    // 204 = "statistics not calculated yet", 404 = nothing by that
    // name: typed errors callers turn into "still computing" or null.
    // Thrown from here they are never cached, as before.
    if (answer.status === 204) {
      throw new ListenBrainzError(204, `LB 204 (not calculated yet): ${call.path}`);
    }
    if (answer.status !== 200) {
      throw new ListenBrainzError(answer.status, `LB ${answer.status}: ${call.path}`);
    }
    if (keepLastGood) void lastGood().remember(key, answer.text);
    return answer.text;
  };

  const { cache } = runtime();
  if (keepLastGood && !cache.has(key)) {
    const kept = await recallGood(key, schema);
    if (kept) cache.seed(key, kept.text, kept.savedAt);
  }
  const live = opts.noStore ? load() : cache.get(key, swrPolicy(opts.revalidate ?? 60), load);
  if (keepLastGood && currentLane() === "foreground" && !(await settlesWithin(live, PATIENCE_MS))) {
    const kept = await recallGood(key, schema);
    if (kept) return kept.value;
  }
  let text: string;
  try {
    text = await live;
  } catch (err) {
    if (!keepLastGood || !(err instanceof ListenBrainzError) || !err.failure) throw err;
    const kept = await recallGood(key, schema);
    if (!kept) throw err;
    return kept.value;
  }
  return schema.parse(JSON.parse(text));
}

/**
 * The owner just changed their listens or loves: forget what is cached
 * about them, in memory and as last good answers, so the next page
 * asks ListenBrainz again and an outage can't bring the old state back.
 */
export function forgetListenBrainzUser(userName: string): void {
  const user = encodeURIComponent(userName);
  const prefixes = [`GET /user/${user}/`, `GET /feedback/user/${user}/`];
  runtime().cache.invalidate((key) => prefixes.some((prefix) => key.startsWith(prefix)));
  for (const prefix of prefixes) lastGood().forgetPrefix(prefix);
}

export async function lbFetch<T>(
  path: string,
  schema: z.ZodType<T>,
  opts: FetchOptions = {},
): Promise<T> {
  // Reads are always anonymous: the owner's token is only ever sent by
  // the write helpers below, so every response is safe to share.
  return read({ host: "api", method: "GET", path, retry: "safe", answers: [404] }, schema, opts);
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
    /** Always ask ListenBrainz — for client-polled live views. */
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
    opts.live ? { noStore: true } : { revalidate: 60 },
  );
  // The same play submitted by two sources (direct scrobble + Last.fm
  // importer) shows once. See lib/listen-dedupe.ts.
  return dedupeListens(result.payload.listens.map(cleanListenInPlace), rawListenFields);
}

/**
 * One raw page of the history for the full-history cache
 * (`lib/listen-history.ts`): up to 1,000 listens strictly older than
 * `maxTs`, newest first. Never cached here; the history itself is
 * the cache.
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
      // Never an old answer: "playing now" from an hour ago would be a lie.
      opts.live ? { noStore: true } : { revalidate: 30, stale: false },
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
      CATALOG(60 * 60 * 6),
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

const DAY_S = 86_400;

/**
 * Name, artist, release and cover of recordings, by MBID. Kept on disk
 * one recording at a time (`lib/keyed-lookup.ts`): the list of loves
 * only asks about the recordings it has never seen, and keeps its
 * covers and links when ListenBrainz is down. A month for a recording
 * with its cover, a day otherwise (a cover may be added any time).
 */
export async function getRecordingMetadata(
  recordingMbids: string[],
): Promise<Map<string, RecordingMetadata>> {
  const revive = (raw: unknown): RecordingMetadata | null => {
    const parsed = RecordingMetadataEntrySchema.safeParse(raw);
    return parsed.success ? parsed.data : null;
  };
  const rt = runtime();
  return keyedLookup<RecordingMetadata>({
    store: (rt.recordings ??= createJsonKv("lb-recordings")),
    keys: recordingMbids,
    batch: 50,
    revive,
    keepSeconds: (value) => (value?.release?.caa_id ? 30 * DAY_S : DAY_S),
    load: async (batch) => {
      // LB's `inc` param expects a literal `+` between values. URLSearchParams
      // would encode it as %2B, which the API rejects with a 400 ("invalid
      // inc argument 'artist+release'"). Build the query string by hand so
      // the plus survives.
      const mbids = encodeURIComponent(batch.join(","));
      const out = new Map<string, RecordingMetadata>();
      // Any JSON will do: entries are checked one by one.
      const json = await read(
        {
          host: "api",
          method: "GET",
          path: `/metadata/recording/?recording_mbids=${mbids}&inc=artist+release`,
          retry: "safe",
        },
        z.record(z.string(), z.unknown()),
        CATALOG(60),
      );
      for (const [mbid, raw] of Object.entries(json)) {
        const entry = revive(raw);
        if (entry) out.set(mbid, entry);
      }
      return out;
    },
  });
}

// ─── User stats ─────────────────────────────────────────────────────

export {
  STAT_RANGES,
  type StatRange,
} from "@/lib/types/stat-range";
import type { StatRange } from "@/lib/types/stat-range";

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
      { revalidate: 60 * 60 },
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
      { revalidate: 60 * 60 },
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
  opts: {
    /**
     * Ask ListenBrainz now, or return null: for code that decides
     * something from the count (the history's weekly check), which must
     * never act on a remembered answer.
     */
    fresh?: boolean;
  } = {},
): Promise<number | null> {
  try {
    const result = await lbFetch(
      `/user/${encodeURIComponent(name)}/listen-count`,
      ListenCountSchema,
      opts.fresh ? { noStore: true } : { revalidate: 60 * 5 },
    );
    return result.payload.count;
  } catch (err) {
    if (err instanceof ListenBrainzError && err.status === 204) return 0;
    return null;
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
      { revalidate: 60 * 60 },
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
      { revalidate: 60 * 60 },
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
      { revalidate: 60 * 60 },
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
      CATALOG(60 * 60 * 6),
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
    const json = await read(
      {
        host: "api",
        method: "POST",
        path: "/popularity/recording",
        body: { recording_mbids: [mbid] },
        // A lookup, although it is a POST: asking twice changes nothing.
        retry: "safe",
      },
      z.unknown(),
      CATALOG(60 * 60 * 6),
    );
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

/**
 * Similar artists, or `null` when ListenBrainz didn't answer (down, error,
 * unreadable body): a caller that stores the list can then tell "no
 * similar artist" from "ask again later".
 */
export async function getSimilarArtistsOrNull(
  mbid: string,
  limit = 12,
): Promise<SimilarArtist[] | null> {
  try {
    const rows = await read(
      {
        host: "labs",
        method: "POST",
        path: "/similar-artists/json",
        body: [{ artist_mbids: [mbid], algorithm: SIMILAR_ARTISTS_ALGORITHM }],
        retry: "safe",
      },
      // A body that isn't a list is a failure, and is never kept.
      z.array(z.unknown()),
      CATALOG(60 * 60 * 24),
    );
    const parsed = z.array(SimilarArtistSchema).safeParse(rows);
    if (!parsed.success) return null;
    // LB returns the seed artist first sometimes — filter it
    return parsed.data
      .filter((a) => a.artist_mbid !== mbid)
      .slice(0, limit);
  } catch {
    return null;
  }
}

/** Similar artists; an empty list when ListenBrainz has none or didn't answer. */
export async function getSimilarArtists(
  mbid: string,
  limit = 12,
): Promise<SimilarArtist[]> {
  return (await getSimilarArtistsOrNull(mbid, limit)) ?? [];
}

export async function getArtistListeners(
  mbid: string,
): Promise<ArtistListeners | null> {
  try {
    const result = await lbFetch(
      `/stats/artist/${encodeURIComponent(mbid)}/listeners`,
      ArtistListenersSchema,
      CATALOG(60 * 60 * 6),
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
    // Only sent with `metadata=true`. A shape we can't read costs the row
    // its fallback text, never the whole list.
    track_metadata: ListenSchema.shape.track_metadata.nullish().catch(null),
  })
  .passthrough();

const FeedbackResponseSchema = z.object({
  count: z.number().optional(),
  total_count: z.number().optional(),
  feedback: z.array(FeedbackItemSchema),
});

export type FeedbackItem = z.infer<typeof FeedbackItemSchema>;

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
  // Names for the loves ListenBrainz never linked to MusicBrainz.
  params.set("metadata", "true");
  if (opts.offset) params.set("offset", String(opts.offset));
  const result = await lbFetch(
    `/feedback/user/${encodeURIComponent(userName)}/get-feedback?${params}`,
    FeedbackResponseSchema,
    { revalidate: 60 * 5 },
  );
  return {
    feedback: result.feedback,
    total: result.total_count ?? result.feedback.length,
  };
}

/**
 * The recordings the user has loved (score=1), by MBID, or by MSID for
 * the loves ListenBrainz never linked to MusicBrainz. Optimized for the
 * track-actions menu, which checks "is this loved?" hundreds of times
 * per render and wants O(1) membership. Throws when ListenBrainz can't
 * say.
 */
export async function getUserLovedRecordings(
  username: string,
): Promise<Set<string>> {
  const params = new URLSearchParams({ score: "1", count: "1000" });
  const result = await lbFetch(
    `/feedback/user/${encodeURIComponent(username)}/get-feedback?${params}`,
    FeedbackResponseSchema,
    { revalidate: 60 },
  );
  const out = new Set<string>();
  for (const f of result.feedback) {
    const id = f.recording_mbid || f.recording_msid;
    if (id) out.add(id);
  }
  return out;
}

// ─── Write helper ───────────────────────────────────────────────────

/**
 * Shared POST wrapper for LB write endpoints. Throws ListenBrainzError
 * on failure, with what went wrong in `failure` — callers (server
 * actions) turn it into an error code.
 *
 * `retry: "unsent"`: a write is sent again only when the first try
 * provably never reached ListenBrainz (connection refused or timed out
 * before anything was sent), so nothing is ever submitted twice.
 */
async function lbPost(path: string, token: string, body: unknown): Promise<void> {
  await send({ host: "api", method: "POST", path, body, token, retry: "unsent" }, z.unknown());
}

// ─── Recording feedback (love / hate / clear) ───────────────────────

/**
 * Submit a love (`1`), hate (`-1`), or clear (`0`) for a recording.
 * Idempotent on LB's side — re-sending the same score is a no-op.
 * `byMsid`: the id is a `recording_msid`, for a track without an MBID.
 */
export async function submitFeedback(
  token: string,
  recordingId: string,
  score: 0 | 1 | -1,
  byMsid = false,
): Promise<void> {
  await lbPost("/feedback/recording-feedback", token, {
    [byMsid ? "recording_msid" : "recording_mbid"]: recordingId,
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

// ─── Submit a corrected listen ──────────────────────────────────────

/**
 * Send one listen at a given (past) time. Used to correct a listen:
 * ListenBrainz has no edit endpoint, so the corrected copy is sent at
 * the same `listened_at` and the old one is deleted afterwards.
 */
export async function submitImportListen(
  token: string,
  listen: {
    listenedAt: number;
    track: string;
    artist: string;
    release: string | null;
    durationMs: number | null;
  },
): Promise<void> {
  const additional_info: Record<string, unknown> = {
    submission_client: "Monochord",
    submission_client_version: "edit",
  };
  if (listen.durationMs) additional_info.duration_ms = listen.durationMs;
  await lbPost("/submit-listens", token, {
    listen_type: "import",
    payload: [
      {
        listened_at: listen.listenedAt,
        track_metadata: {
          track_name: listen.track,
          artist_name: listen.artist,
          ...(listen.release ? { release_name: listen.release } : {}),
          additional_info,
        },
      },
    ],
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
    const answer = await send(
      { host: "api", method: "GET", path: "/validate-token", token, retry: "safe", answers: [400, 401] },
      ValidateTokenSchema,
    );
    if (!answer.value) return { status: "invalid" };
    const name = answer.value.user_name?.trim();
    return answer.value.valid && name ? { status: "valid", userName: name } : { status: "invalid" };
  } catch {
    return { status: "unreachable" };
  }
}
