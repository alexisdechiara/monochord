import "server-only";

import { cache } from "react";
import { z } from "zod";
import { apiBaseUrl } from "@/lib/api-base-url";
import { USER_AGENT } from "@/lib/user-agent";
import { currentLane } from "@/lib/background-work";
import { createRateQueue, QueueFullError, type RateQueue } from "@/lib/rate-queue";
import { createTtlCache, type TtlCache } from "@/lib/ttl-cache";
import { createJsonKv } from "@/lib/json-kv";
import { createPersistentTier, type PersistentTier } from "@/lib/persistent-tier";

/**
 * Where the MusicBrainz API lives. `MUSICBRAINZ_API_URL` points Monochord
 * at another server (a mirror, or the stand-in the browser tests use).
 * Read at call time; links in the pages still go to musicbrainz.org.
 */
const mbBase = () => `${apiBaseUrl(process.env.MUSICBRAINZ_API_URL, "https://musicbrainz.org")}/ws/2`;

// MusicBrainz allows one request a second per IP. Spacing calls exactly
// 1000 ms apart at our end isn't enough: network jitter lands some of
// them closer together at theirs, and MusicBrainz answers those with a
// 503 "server is currently busy" (its rate-limit reply). A tenth of a
// second of margin keeps them apart.
const MIN_INTERVAL_MS = 1100;

// After a busy reply, cache warming stays out of the queue this long, so
// the visitor's retry and the next pages get every slot.
const BACKGROUND_BACKOFF_MS = 30_000;

// Hard ceiling on a single MB HTTP round-trip. MB normally answers
// sub-second to ~2s; when it degrades it can sit on a connection for
// 40s+ (observed in prod). Without an abort, a slow MB response keeps
// the serverless function alive until Vercel's execution limit kills
// it with a 504 — and a 504 means the calling route's try/catch
// fallback (e.g. lookup routes' graceful 302 to /search) never runs,
// because a hung request never throws. Aborting at 8s converts that
// silent hang into a thrown TimeoutError the callers already handle,
// well under the function limit and far above MB's healthy latency.
const MB_FETCH_TIMEOUT_MS = 8000;

// Exported so entity pages can tell a genuine "not found" (status 404 →
// notFound()) from a transient failure (429/5xx/timeout → rethrow to the
// refreshable error boundary) instead of caching a bogus 404.
export class MusicBrainzError extends Error {
  // Next.js preserves `digest` across the server→client error boundary
  // even in production (where the message is sanitized), so we tag
  // 429s with a known string and let `app/(app)/error.tsx` show
  // a rate-limit-specific page instead of the generic fallback.
  digest?: string;
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
    // 503 is how MusicBrainz says "slow down" (and our own full queue).
    if (status === 429 || status === 503) {
      this.digest = "MB_RATE_LIMITED";
    }
  }
}

// In-process queue: 1 request per second to MusicBrainz, which allows
// no more per client IP. Monochord runs one container, so no shared
// store is needed. Calls made for a visitor take the next slot before
// background work (cache warming, see lib/background-work.ts).
//
// The visitor lane is bounded: past MAX_PENDING waiting calls (two
// minutes of work), new ones fail at once with a 503 instead of piling
// up behind a flood and stalling every page for minutes.
const MAX_PENDING = 120;
const MAX_BACKGROUND = 20;

// One queue per process, even if several route bundles load this module.
const QUEUE_KEY = Symbol.for("monochord.musicbrainz-queue");
const g = globalThis as unknown as {
  [QUEUE_KEY]?: {
    queue: RateQueue;
    responses: TtlCache<unknown>;
    persisted?: PersistentTier;
  };
};
const shared = (g[QUEUE_KEY] ??= {
  queue: createRateQueue({
    intervalMs: MIN_INTERVAL_MS,
    maxForeground: MAX_PENDING,
    maxBackground: MAX_BACKGROUND,
  }),
  // Parsed responses, answered without waiting for a queue slot. Next's
  // data cache would also answer them, but only after the 1-second slot:
  // without this, an artist page cost one second per MusicBrainz call
  // even when every call was cached.
  responses: createTtlCache<unknown>(1500),
});

/** Visitor calls waiting in the MusicBrainz queue right now (read-only). */
export function musicBrainzQueueDepth(): number {
  return shared.queue.depth("foreground");
}

async function queue<T>(fn: () => Promise<T>): Promise<T> {
  try {
    await shared.queue.slot(currentLane());
  } catch (e) {
    if (e instanceof QueueFullError) throw new MusicBrainzError(503, "MusicBrainz queue full");
    throw e;
  }
  return fn();
}

// Overall wall-clock budget for a single name→MBID *lookup* request.
//
// MB_FETCH_TIMEOUT_MS (8s) bounds one HTTP round-trip, but the
// /artist|recording|release-group/lookup route handlers go through the
// per-instance 1-req/sec `localQueue`: under a burst (chart cards fire
// many release-group lookups per page load) a request can sit in the
// queue for many seconds *before* its fetch even starts, then take up to
// another 8s. The combined queue-wait + fetch time can blow past Vercel's
// function limit, at which point the platform kills the invocation with a
// 5xx — and each route's graceful `catch { /* fall through */ } → 302
// /search` never runs, because a killed function never returns.
//
// `withLookupDeadline` caps the *whole* operation (queue wait + fetch) so
// the handler always returns in time to fall through to its 302 /search
// fallback instead of being reaped as a 504. Kept under the platform
// limit with margin. The thrown deadline lands in the existing catch.
export const LOOKUP_DEADLINE_MS = 7000;

export function withLookupDeadline<T>(
  promise: Promise<T>,
  ms = LOOKUP_DEADLINE_MS,
): Promise<T> {
  let timer: ReturnType<typeof setTimeout>;
  const deadline = new Promise<never>((_, reject) => {
    timer = setTimeout(
      () => reject(new Error(`MB lookup exceeded ${ms}ms`)),
      ms,
    );
  });
  return Promise.race([promise, deadline]).finally(() => clearTimeout(timer));
}

export const cacheTagsMB = {
  artist: (mbid: string) => `mb:artist:${mbid}`,
  releaseGroup: (mbid: string) => `mb:release-group:${mbid}`,
  release: (mbid: string) => `mb:release:${mbid}`,
  recording: (mbid: string) => `mb:recording:${mbid}`,
  search: (q: string) => `mb:search:${q}`,
};

interface FetchOptions {
  revalidate?: number;
  tags?: string[];
}

// Answers kept in the database (`kv` store "mb-responses"), so a deploy
// or a restart doesn't send every page back through the 1-request-a-
// second queue. Kept 30 days: past its freshness (the call's
// `revalidate`), an entry is only used when MusicBrainz is busy or down.
const PERSIST_STALE_MS = 30 * 24 * 60 * 60 * 1000;
// An artist with every relation is ~100 kB; larger answers (big browse
// pages) aren't worth a row.
const PERSIST_MAX_CHARS = 512_000;

function persistedTier(): PersistentTier {
  // Created on first use, after instrumentation.ts has opened the database.
  return (shared.persisted ??= createPersistentTier({
    store: createJsonKv("mb-responses.json"),
    staleMs: PERSIST_STALE_MS,
    maxValueLength: PERSIST_MAX_CHARS,
  }));
}

/** Upstream busy, rate-limited, timed out or unreachable: worth a stale answer. */
function isTransientMusicBrainzError(err: unknown): boolean {
  return err instanceof MusicBrainzError && (err.status === 429 || err.status >= 500);
}

async function mbFetch<T>(
  path: string,
  schema: z.ZodSchema<T>,
  opts: FetchOptions = {},
): Promise<T> {
  const ttlMs = (opts.revalidate ?? 60 * 60 * 24) * 1000;
  // Memory first (no queue slot), then the database, then the queue.
  return shared.responses.get(path, ttlMs, () =>
    persistedTier().get(
      path,
      ttlMs,
      () => fetchQueued(path, schema, opts),
      (raw) => schema.parse(raw),
      isTransientMusicBrainzError,
    ),
  ) as Promise<T>;
}

async function fetchQueued<T>(
  path: string,
  schema: z.ZodSchema<T>,
  opts: FetchOptions,
): Promise<T> {
  return queue(async () => {
    const sep = path.includes("?") ? "&" : "?";
    const url = `${mbBase()}${path}${sep}fmt=json`;
    const doFetch = async (): Promise<Response> => {
      try {
        // eslint-disable-next-line no-restricted-globals -- has its own timeout below
        return await fetch(url, {
          headers: { "User-Agent": USER_AGENT, Accept: "application/json" },
          signal: AbortSignal.timeout(MB_FETCH_TIMEOUT_MS),
          next: {
            revalidate: opts.revalidate ?? 60 * 60 * 24,
            tags: opts.tags,
          },
        });
      } catch (e) {
        // AbortSignal.timeout fires a TimeoutError DOMException; network
        // failures throw TypeError. Normalize both into a
        // MusicBrainzError so callers get the consistent `digest` and we
        // never let a raw hang/abort escape as an unhandled 504. 504
        // here is "we gave up on MB", not "we crashed".
        const aborted = e instanceof DOMException && e.name === "TimeoutError";
        throw new MusicBrainzError(
          504,
          aborted
            ? `MB timeout after ${MB_FETCH_TIMEOUT_MS}ms: ${path}`
            : `MB fetch failed: ${e instanceof Error ? e.message : String(e)}`,
        );
      }
    };

    let res = await doFetch();
    // Rate-limit resilience. MusicBrainz says "slow down" with a 503
    // ("server is currently busy") and sometimes a 429. Honor its
    // Retry-After (capped) and retry ONCE, and keep background work out
    // of the queue for a while. Bounded so worst-case latency (≤2s wait
    // + one 8s fetch) stays reasonable. A second refusal falls through
    // to the throw below; the persistent tier then serves a stale copy
    // when it has one.
    if (res.status === 429 || res.status === 503) {
      shared.queue.holdBackground(BACKGROUND_BACKOFF_MS);
      const retryAfter = Number(res.headers.get("Retry-After"));
      const waitMs = Math.min(
        Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter * 1000 : 1000,
        2000,
      );
      await new Promise((r) => setTimeout(r, waitMs));
      res = await doFetch();
    }
    if (!res.ok) {
      const body = await res.text().catch(() => "");
      if (res.status === 429 || res.status === 503) {
        // Still refused after the single retry above: log it, mbFetch is
        // otherwise silent.
        console.warn(`[mb-${res.status}] refused after retry: ${path}`);
      }
      throw new MusicBrainzError(res.status, `MB ${res.status}: ${body.slice(0, 200)}`);
    }
    const json = await res.json();
    return schema.parse(json);
  });
}

const AreaSchema = z
  .object({
    id: z.string(),
    name: z.string(),
    "sort-name": z.string().optional(),
    "iso-3166-1-codes": z.array(z.string()).optional(),
  })
  .partial()
  .passthrough();

const ArtistRelationSchema = z
  .object({
    type: z.string(),
    direction: z.enum(["forward", "backward"]).optional(),
    begin: z.string().nullish(),
    end: z.string().nullish(),
    ended: z.boolean().nullish(),
    attributes: z.array(z.string()).optional(),
    artist: z
      .object({
        id: z.string(),
        name: z.string(),
        "sort-name": z.string().optional(),
        disambiguation: z.string().optional(),
      })
      .partial()
      .passthrough(),
  })
  .passthrough();

const UrlRelationSchema = z
  .object({
    type: z.string(),
    url: z.object({ resource: z.string() }).passthrough(),
  })
  .passthrough();

// Label relations ("recording contract") on artists, and work relations
// (with the work's own writer credits) on recordings. Kept loose: the
// pure readers in lib/artist-relations.ts and lib/mb-credits.ts check
// every field they use.
const LabelRelationSchema = z
  .object({
    type: z.string(),
    begin: z.string().nullish(),
    end: z.string().nullish(),
    label: z.object({ id: z.string(), name: z.string() }).passthrough(),
  })
  .passthrough();

const WorkRelationSchema = z
  .object({
    type: z.string(),
    work: z
      .object({
        id: z.string(),
        title: z.string().optional(),
        relations: z.array(z.unknown()).optional(),
      })
      .passthrough(),
  })
  .passthrough();

const ArtistSchema = z.object({
  id: z.string(),
  name: z.string(),
  "sort-name": z.string().optional(),
  type: z.string().nullish(),
  country: z.string().nullish(),
  area: AreaSchema.nullish(),
  "begin-area": AreaSchema.nullish(),
  "life-span": z
    .object({
      begin: z.string().nullish(),
      end: z.string().nullish(),
      ended: z.boolean().nullish(),
    })
    .partial()
    .nullish(),
  disambiguation: z.string().nullish(),
  tags: z
    .array(z.object({ name: z.string(), count: z.number() }))
    .optional(),
  genres: z
    .array(z.object({ name: z.string(), count: z.number() }))
    .optional(),
  aliases: z
    .array(
      z
        .object({
          name: z.string(),
          locale: z.string().nullish(),
          primary: z.boolean().nullish(),
          type: z.string().nullish(),
        })
        .passthrough(),
    )
    .optional(),
  rating: z
    .object({
      value: z.number().nullish(),
      "votes-count": z.number().optional(),
    })
    .partial()
    .nullish(),
});

export type Artist = z.infer<typeof ArtistSchema>;

const ArtistDetailSchema = ArtistSchema.extend({
  relations: z
    .array(z.union([ArtistRelationSchema, UrlRelationSchema, LabelRelationSchema]))
    .optional(),
});

export type ArtistDetail = z.infer<typeof ArtistDetailSchema>;

export type ArtistMember = {
  artist: { id: string; name: string };
  attributes?: string[];
  begin?: string | null;
  end?: string | null;
  ended?: boolean | null;
};

export type ArtistExternalLink = {
  type: string;
  url: string;
};

/**
 * MB returns the same `relations` shape on artists, release-groups, and
 * other entities — accept any input with that field rather than tying
 * the helper to ArtistDetail. Zod's union of two passthrough schemas
 * widens member fields to `unknown` after a `"x" in y` narrow, so we
 * cast the matched URL relation to its concrete shape (the runtime
 * `"url" in rel` check makes this safe).
 */
type MbArtistRelation = z.infer<typeof ArtistRelationSchema>;
type MbUrlRelation = z.infer<typeof UrlRelationSchema>;

export function partitionArtistRelations(detail: {
  relations?: readonly object[];
}): {
  members: ArtistMember[];
  memberOf: ArtistMember[];
  collaborators: ArtistMember[];
  urls: ArtistExternalLink[];
} {
  const members: ArtistMember[] = [];
  const memberOf: ArtistMember[] = [];
  const collaborators: ArtistMember[] = [];
  const urls: ArtistExternalLink[] = [];

  for (const raw of detail.relations ?? []) {
    if ("url" in raw) {
      const urlRel = raw as MbUrlRelation;
      urls.push({ type: urlRel.type, url: urlRel.url.resource });
      continue;
    }
    if (!("artist" in raw)) continue;
    const rel = raw as MbArtistRelation;
    if (!rel.artist?.id || !rel.artist?.name) continue;
    const entry: ArtistMember = {
      artist: { id: rel.artist.id, name: rel.artist.name },
      attributes: rel.attributes,
      begin: rel.begin,
      end: rel.end,
      ended: rel.ended,
    };
    if (rel.type === "member of band") {
      // backward = "X is a member of this artist" → bandmember of THIS group
      // forward = "this artist is a member of X" → THIS artist's parent groups
      if (rel.direction === "backward") members.push(entry);
      else memberOf.push(entry);
    } else if (rel.type === "collaboration") {
      collaborators.push(entry);
    }
  }

  return { members, memberOf, collaborators, urls };
}

// Request-memoized via React `cache()` so the entity page's body AND its
// `generateMetadata` (both of which call this in the same request) share a
// single MB queue slot + fetch instead of taking two serial 1-req/sec
// slots. Halves the per-cold-render MB wall-clock a bot's unique-MBID
// enumeration would otherwise rack up (see the Fluid-Memory cost notes in
// AGENTS.md "Bot-protection"). cache() only dedupes within one request —
// cross-request caching is still the Next data cache in `mbFetch`.
export const getArtist = cache(
  async (mbid: string): Promise<ArtistDetail> => {
    return mbFetch(
      `/artist/${encodeURIComponent(mbid)}?inc=tags+genres+aliases+ratings+artist-rels+url-rels+label-rels`,
      ArtistDetailSchema,
      { tags: [cacheTagsMB.artist(mbid)] },
    );
  },
);

const ArtistCreditSchema = z.array(
  z
    .object({
      name: z.string(),
      joinphrase: z.string().optional(),
      artist: z
        .object({
          id: z.string(),
          name: z.string(),
          "sort-name": z.string().optional(),
          disambiguation: z.string().optional(),
        })
        .partial()
        .passthrough(),
    })
    .passthrough(),
);

const ReleaseStubSchema = z
  .object({
    id: z.string(),
    title: z.string(),
    status: z.string().nullish(),
    date: z.string().nullish(),
    country: z.string().nullish(),
    "track-count": z.number().nullish(),
    disambiguation: z.string().nullish(),
    "release-events": z
      .array(
        z
          .object({
            date: z.string().nullish(),
            area: z
              .object({
                name: z.string(),
                "iso-3166-1-codes": z.array(z.string()).optional(),
              })
              .partial()
              .passthrough()
              .nullish(),
          })
          .partial()
          .passthrough(),
      )
      .optional(),
    media: z
      .array(
        z
          .object({
            format: z.string().nullish(),
            "track-count": z.number().nullish(),
          })
          .partial()
          .passthrough(),
      )
      .optional(),
  })
  .passthrough();

const ReleaseGroupSchema = z.object({
  id: z.string(),
  title: z.string(),
  "primary-type": z.string().nullish(),
  "secondary-types": z.array(z.string()).optional(),
  "first-release-date": z.string().nullish(),
  disambiguation: z.string().nullish(),
});

export type ReleaseGroup = z.infer<typeof ReleaseGroupSchema>;

const ReleaseGroupDetailSchema = ReleaseGroupSchema.extend({
  "artist-credit": ArtistCreditSchema.optional(),
  releases: z.array(ReleaseStubSchema).optional(),
  tags: z
    .array(z.object({ name: z.string(), count: z.number() }))
    .optional(),
  genres: z
    .array(z.object({ name: z.string(), count: z.number() }))
    .optional(),
  relations: z.array(z.union([ArtistRelationSchema, UrlRelationSchema])).optional(),
});

export type ReleaseGroupDetail = z.infer<typeof ReleaseGroupDetailSchema>;
export type ReleaseStub = z.infer<typeof ReleaseStubSchema>;

// Request-memoized (see getArtist) — body + generateMetadata share one slot.
export const getReleaseGroup = cache(
  async (mbid: string): Promise<ReleaseGroupDetail> => {
    return mbFetch(
      `/release-group/${encodeURIComponent(mbid)}?inc=artist-credits+releases+tags+genres+url-rels+ratings`,
      ReleaseGroupDetailSchema,
      { tags: [cacheTagsMB.releaseGroup(mbid)] },
    );
  },
);

const TrackSchema = z
  .object({
    id: z.string(),
    number: z.string().optional(),
    position: z.number().optional(),
    title: z.string(),
    length: z.number().nullish(),
    "artist-credit": ArtistCreditSchema.optional(),
    recording: z
      .object({
        id: z.string(),
        title: z.string(),
        length: z.number().nullish(),
      })
      .partial()
      .passthrough()
      .optional(),
  })
  .passthrough();

const MediumSchema = z
  .object({
    format: z.string().nullish(),
    title: z.string().optional(),
    position: z.number().optional(),
    "track-count": z.number().nullish(),
    tracks: z.array(TrackSchema).optional(),
  })
  .passthrough();

const ReleaseDetailSchema = z
  .object({
    id: z.string(),
    title: z.string(),
    status: z.string().nullish(),
    date: z.string().nullish(),
    country: z.string().nullish(),
    "release-group": ReleaseGroupSchema.nullish(),
    "artist-credit": ArtistCreditSchema.optional(),
    media: z.array(MediumSchema).optional(),
    // Streaming / purchase / review url-rels — release-level URLs are
    // often denser than release-group-level ones (e.g. Spotify and
    // Apple Music are usually attached to a specific edition rather
    // than the abstract release group). The album page merges these
    // with the rg-level rels for the favicon row.
    relations: z
      .array(z.union([ArtistRelationSchema, UrlRelationSchema]))
      .optional(),
    "label-info": z
      .array(
        z
          .object({
            "catalog-number": z.string().nullish(),
            label: z.object({ id: z.string(), name: z.string() }).passthrough().nullish(),
          })
          .passthrough(),
      )
      .optional(),
  })
  .passthrough();

export type ReleaseDetail = z.infer<typeof ReleaseDetailSchema>;
export type Track = z.infer<typeof TrackSchema>;

export async function getRelease(mbid: string): Promise<ReleaseDetail> {
  return mbFetch(
    `/release/${encodeURIComponent(mbid)}?inc=recordings+artist-credits+release-groups+url-rels+artist-rels+labels`,
    ReleaseDetailSchema,
    { tags: [cacheTagsMB.release(mbid)] },
  );
}

/**
 * Resolve a MusicBrainz RELEASE id to its parent RELEASE-GROUP id.
 *
 * Albums must always link to the release-group, never a release (AGENTS.md
 * §1), but some sources hand us a release id instead: Parachord album pages
 * that have loaded a specific release, older shared `/release-group/<id>`
 * links, ListenBrainz release feeds. A release belongs to exactly one
 * release group; this returns that group's id, or `null` if `mbid` isn't a
 * resolvable release (unknown id, or a transient/timed-out MB call).
 *
 * Deadline-bounded and fail-soft (returns null rather than throwing) so
 * callers can treat null as "couldn't map — fall back." `getRelease` is
 * cache-tagged, so the mapping is cheap on repeat and edge-cacheable at the
 * call site. See #107.
 */
export async function resolveReleaseGroupIdFromRelease(
  mbid: string,
): Promise<string | null> {
  try {
    const release = await withLookupDeadline(getRelease(mbid));
    return release["release-group"]?.id ?? null;
  } catch {
    return null;
  }
}

// MB recording: a single performance — distinct from a Track (which is a
// recording placed on a specific medium of a specific release). A
// recording can appear on many releases / release-groups.

const RecordingReleaseSchema = z
  .object({
    id: z.string(),
    title: z.string(),
    status: z.string().nullish(),
    date: z.string().nullish(),
    "release-group": ReleaseGroupSchema.nullish(),
    "artist-credit": ArtistCreditSchema.optional(),
  })
  .passthrough();

const RecordingDetailSchema = z
  .object({
    id: z.string(),
    title: z.string(),
    /** Length in milliseconds; null on incomplete entries. */
    length: z.number().nullish(),
    disambiguation: z.string().nullish(),
    "first-release-date": z.string().nullish(),
    isrcs: z.array(z.string()).optional(),
    "artist-credit": ArtistCreditSchema.optional(),
    releases: z.array(RecordingReleaseSchema).optional(),
    relations: z
      .array(z.union([ArtistRelationSchema, UrlRelationSchema, WorkRelationSchema]))
      .optional(),
    tags: z
      .array(z.object({ name: z.string(), count: z.number() }))
      .optional(),
    genres: z
      .array(z.object({ name: z.string(), count: z.number() }))
      .optional(),
    rating: z
      .object({
        value: z.number().nullish(),
        "votes-count": z.number().optional(),
      })
      .partial()
      .nullish(),
  })
  .passthrough();

export type RecordingDetail = z.infer<typeof RecordingDetailSchema>;
export type RecordingRelease = z.infer<typeof RecordingReleaseSchema>;

// Request-memoized (see getArtist) — body + generateMetadata share one slot.
export const getRecording = cache(
  async (mbid: string): Promise<RecordingDetail> => {
    return mbFetch(
      `/recording/${encodeURIComponent(mbid)}?inc=artist-credits+releases+release-groups+tags+genres+url-rels+isrcs+ratings+artist-rels+work-rels+work-level-rels`,
      RecordingDetailSchema,
      { tags: [cacheTagsMB.recording(mbid)] },
    );
  },
);

const IsrcLookupSchema = z.object({
  recordings: z.array(z.object({ id: z.string() }).passthrough()).optional(),
});

/**
 * Resolve an ISRC to a recording MBID via MusicBrainz's exact ISRC
 * lookup (`/ws/2/isrc/{isrc}`) — a different endpoint from the
 * artist/title recording *search*. An ISRC is an exact recording
 * identifier, so the first result is a safe, deterministic pick with
 * none of the wrong-variant risk a fuzzy search carries. (MB
 * occasionally has the same ISRC on more than one recording from
 * merges/re-releases; first-result is the pragmatic choice.)
 *
 * Returns null on miss / 404 / MB unreachable — callers should treat
 * that as "couldn't resolve, retry later", never cache it as
 * authoritative. Goes through `mbFetch` (rate limit + UA) under the
 * shared lookup deadline, like every other MB call.
 */
export async function lookupRecordingMbidByIsrc(
  isrc: string,
): Promise<string | null> {
  try {
    const data = await withLookupDeadline(
      mbFetch(`/isrc/${encodeURIComponent(isrc)}`, IsrcLookupSchema, {
        tags: [`mb:isrc:${isrc.toUpperCase()}`],
      }),
      LOOKUP_DEADLINE_MS,
    );
    return data.recordings?.[0]?.id ?? null;
  } catch {
    return null;
  }
}

/**
 * Reduce a recording's `releases` array to one entry per
 * release-group, preferring the earliest official release inside each
 * group. Used by the recording page to render an "Appears on" list of
 * canonical albums rather than a flood of CD/vinyl/region variants.
 */
export function dedupeReleaseGroups(
  releases: RecordingRelease[] | undefined,
): RecordingRelease[] {
  if (!releases || releases.length === 0) return [];
  const byGroup = new Map<string, RecordingRelease>();
  for (const r of releases) {
    const rgId = r["release-group"]?.id;
    if (!rgId) continue;
    const existing = byGroup.get(rgId);
    if (!existing) {
      byGroup.set(rgId, r);
      continue;
    }
    // Prefer Official over other statuses, then earlier dates.
    const isBetter =
      (r.status === "Official" && existing.status !== "Official") ||
      (r.status === existing.status &&
        (r.date ?? "9999") < (existing.date ?? "9999"));
    if (isBetter) byGroup.set(rgId, r);
  }
  return [...byGroup.values()].sort((a, b) =>
    (a.date ?? "9999").localeCompare(b.date ?? "9999"),
  );
}

/**
 * Pick the most representative release from a release group:
 * 1. Status = "Official" preferred
 * 2. Earliest date (typically the original release)
 * 3. Fall back to the first release if none qualify
 */
export function pickCanonicalRelease(
  rg: ReleaseGroupDetail,
): ReleaseStub | null {
  const releases = rg.releases ?? [];
  if (releases.length === 0) return null;
  const official = releases.filter((r) => r.status === "Official");
  const pool = official.length > 0 ? official : releases;
  // Prefer the XW (worldwide) edition over any country-specific one.
  // MB editors conventionally attach streaming-service url-rels
  // (Spotify / Apple / Deezer / etc.) to the XW release because those
  // links apply globally. After that, fall back to earliest date.
  return pool.slice().sort((a, b) => {
    const ax = a.country === "XW" ? 0 : 1;
    const bx = b.country === "XW" ? 0 : 1;
    if (ax !== bx) return ax - bx;
    return (a.date ?? "9999").localeCompare(b.date ?? "9999");
  })[0];
}

export function formatArtistCredit(
  credit: z.infer<typeof ArtistCreditSchema> | undefined,
): { name: string; primaryArtistId: string | null; parts: Array<{ name: string; id: string | null; join: string }> } {
  if (!credit || credit.length === 0) {
    // MusicBrainz's own placeholder name (the "[unknown]" special-purpose
    // artist): language-neutral, unlike an English "Unknown".
    return { name: "[unknown]", primaryArtistId: null, parts: [] };
  }
  const parts = credit.map((c) => ({
    name: c.name,
    id: c.artist?.id ?? null,
    join: c.joinphrase ?? "",
  }));
  const name = parts.map((p) => p.name + p.join).join("");
  return { name, primaryArtistId: parts[0]?.id ?? null, parts };
}

const ArtistReleaseGroupsSchema = z.object({
  "release-group-count": z.number().optional(),
  "release-groups": z.array(ReleaseGroupSchema),
});

/**
 * Fetch ALL release groups for an artist by paging through MB's browse endpoint.
 * Caps out at 500 to avoid pathological cases (very prolific artists).
 */
export async function getArtistReleaseGroups(
  mbid: string,
): Promise<ReleaseGroup[]> {
  const PAGE = 100;
  // Cap at 200 release groups (2 paginated MB calls). Even prolific
  // artists like Bob Dylan top out around 100-150 release groups
  // before deep cuts (compilations, video releases, foreign-edition
  // re-issues) take over — and those tend to bucket as Compilation /
  // Other anyway. Going from 500 → 200 saves up to 3 MB calls per
  // artist render at the 1-req/sec MB rate limit, which is the
  // dominant CPU cost on Vercel for cold artist pages.
  const MAX = 200;
  const all: ReleaseGroup[] = [];
  // MB sometimes returns the same release-group across pagination
  // boundaries when the underlying ordering shifts mid-fetch — dedupe
  // by MBID so React doesn't choke on duplicate keys.
  const seen = new Set<string>();
  let offset = 0;
  while (offset < MAX) {
    const params = new URLSearchParams({
      artist: mbid,
      limit: String(PAGE),
      offset: String(offset),
    });
    const result = await mbFetch(
      `/release-group?${params}`,
      ArtistReleaseGroupsSchema,
      {
        revalidate: 60 * 60 * 24,
        tags: [cacheTagsMB.artist(mbid), `mb:artist:${mbid}:rgs`],
      },
    );
    for (const rg of result["release-groups"]) {
      if (seen.has(rg.id)) continue;
      seen.add(rg.id);
      all.push(rg);
    }
    if (result["release-groups"].length < PAGE) break;
    offset += PAGE;
  }
  return all;
}

export type DiscographyBucket = {
  type: string;
  releaseGroups: ReleaseGroup[];
};

const STUDIO_TYPES = ["Album", "EP", "Single"] as const;
type StudioType = (typeof STUDIO_TYPES)[number];

/**
 * Bucket an artist's release groups into Albums / EPs / Singles.
 * Studio releases only — anything tagged as a Compilation, Live, Remix,
 * Soundtrack, Demo, Audio drama, or Spokenword secondary type is
 * filtered out.
 *
 * NOT filtered: Mixtape/Street. Mixtapes are a first-class, formally
 * released format in hip-hop/rap (often on major labels and every major
 * streaming service), so hiding them erases real discography (see #82).
 */
export function bucketDiscography(
  groups: ReleaseGroup[],
): DiscographyBucket[] {
  const NON_STUDIO_SECONDARY = new Set([
    "Compilation",
    "Live",
    "Remix",
    "Soundtrack",
    "Demo",
    "Audio drama",
    "Spokenword",
    "Interview",
    "DJ-mix",
  ]);
  const studio = groups.filter((g) => {
    const primary = g["primary-type"];
    if (!primary || !STUDIO_TYPES.includes(primary as StudioType)) return false;
    return !(g["secondary-types"] ?? []).some((s) =>
      NON_STUDIO_SECONDARY.has(s),
    );
  });

  const byType = new Map<StudioType, ReleaseGroup[]>();
  for (const g of studio) {
    const primary = g["primary-type"] as StudioType;
    if (!byType.has(primary)) byType.set(primary, []);
    byType.get(primary)!.push(g);
  }

  for (const items of byType.values()) {
    items.sort((a, b) => {
      const da = a["first-release-date"] ?? "";
      const db = b["first-release-date"] ?? "";
      return db.localeCompare(da);
    });
  }

  return STUDIO_TYPES.filter((t) => byType.has(t)).map((type) => ({
    type,
    releaseGroups: byType.get(type)!,
  }));
}

const ArtistSearchSchema = z.object({
  artists: z.array(ArtistSchema.extend({ score: z.number().optional() })),
  count: z.number().optional(),
});

/**
 * Lower-case + trim + collapse internal whitespace. Applied to the
 * search-query string before it becomes part of the path that `mbFetch`
 * uses as its cache key. MB Lucene *term* matching is case-insensitive
 * server-side, so two queries that differ only in case or whitespace
 * return the same data — without this normalization they each hash to
 * a distinct cache entry, fragmenting the cache and giving an attacker
 * a cheap way to inflate it. Pure cosmetic correctness, not a security
 * fix on its own, but it removes a minor abuse vector.
 *
 * EXCEPTION — the Lucene boolean operators `AND` / `OR` / `NOT` are
 * case-SENSITIVE: only when upper-cased does MB treat them as operators;
 * lower-cased they become literal search terms. Blanket-lowercasing a
 * structured query like `recording:"title" AND artist:"name"` therefore
 * turned it into a loose OR match, which silently resolved the lookup
 * routes (recording / release-group) and the cover-art resolver to the
 * wrong same-artist recording/release. So we lowercase every token
 * except a standalone upper-case operator. (Terms inside quotes are
 * still lowercased — harmless, since term matching is case-insensitive
 * — because splitting on whitespace and rejoining preserves the quotes.)
 */
function normalizeSearchQuery(query: string): string {
  return query
    .trim()
    .replace(/\s+/g, " ")
    .split(" ")
    .map((token) =>
      token === "AND" || token === "OR" || token === "NOT"
        ? token
        : token.toLowerCase(),
    )
    .join(" ");
}

export async function searchArtists(query: string, limit = 8) {
  const q = normalizeSearchQuery(query);
  if (!q) return [];
  const params = new URLSearchParams({ query: q, limit: String(limit) });
  const result = await mbFetch(
    `/artist?${params}`,
    ArtistSearchSchema,
    { revalidate: 60 * 60, tags: [cacheTagsMB.search(q)] },
  );
  return result.artists;
}

/**
 * Resolve an artist NAME to its most-likely MBID via a quoted exact-phrase
 * search, or null. Deadline-bounded and fail-soft. Shared by the
 * `/artist/lookup` click redirect and the name→image path (#106) so both
 * resolve a name the same way — the avatar a MBID-less row shows matches the
 * artist its name-link navigates to. Quoting biases MB toward an exact phrase
 * so common-word names don't fan out to unrelated artists.
 */
export async function resolveArtistMbidByName(
  name: string,
): Promise<string | null> {
  const n = name.trim();
  if (!n) return null;
  try {
    const q = `artist:"${n.replace(/"/g, '\\"')}"`;
    const results = await withLookupDeadline(searchArtists(q, 5));
    return results[0]?.id ?? null;
  } catch {
    return null;
  }
}

const ReleaseGroupSearchSchema = z.object({
  "release-groups": z.array(
    z.object({
      id: z.string(),
      title: z.string(),
      "primary-type": z.string().nullish(),
      "first-release-date": z.string().nullish(),
      "artist-credit": z
        .array(
          z.object({
            name: z.string(),
            joinphrase: z.string().optional(),
            artist: z.object({ id: z.string(), name: z.string() }),
          }),
        )
        .optional(),
      score: z.number().optional(),
    }),
  ),
});

export async function searchReleaseGroups(query: string, limit = 8) {
  const q = normalizeSearchQuery(query);
  if (!q) return [];
  const params = new URLSearchParams({ query: q, limit: String(limit) });
  const result = await mbFetch(
    `/release-group?${params}`,
    ReleaseGroupSearchSchema,
    { revalidate: 60 * 60 },
  );
  return result["release-groups"];
}

const RecordingSearchSchema = z.object({
  recordings: z.array(
    z.object({
      id: z.string(),
      title: z.string(),
      length: z.number().nullish(),
      "artist-credit": z
        .array(
          z.object({
            name: z.string(),
            joinphrase: z.string().optional(),
            artist: z.object({ id: z.string(), name: z.string() }),
          }),
        )
        .optional(),
      score: z.number().optional(),
    }),
  ),
});

/**
 * MB recording search — used by `/recording/lookup` to resolve a
 * (artist, title) pair to a recording MBID at click time.
 */
export async function searchRecordings(query: string, limit = 8) {
  const q = normalizeSearchQuery(query);
  if (!q) return [];
  const params = new URLSearchParams({ query: q, limit: String(limit) });
  const result = await mbFetch(`/recording?${params}`, RecordingSearchSchema, {
    revalidate: 60 * 60,
  });
  return result.recordings;
}


const EventBrowseSchema = z
  .object({ events: z.array(z.unknown()).optional() })
  .passthrough();

/**
 * An artist's events with their place (coordinates included), for the
 * concerts block. Raw: lib/concerts.ts reads and filters them. Kept a
 * day; called from the background lane only.
 */
export async function getArtistEvents(mbid: string): Promise<unknown> {
  return mbFetch(
    `/event?artist=${encodeURIComponent(mbid)}&inc=place-rels&limit=100`,
    EventBrowseSchema,
    { revalidate: 60 * 60 * 24 },
  );
}
