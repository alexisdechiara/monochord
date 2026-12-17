/**
 * Pure building blocks for the owner's full listening history, cached
 * as one JSON file on the data volume (see `lib/listen-history.ts`).
 *
 * ListenBrainz only serves the raw history page by page (1,000 listens
 * per call, newest first), so the cache is built by walking backwards
 * with `max_ts` once, then topped up with the newest pages. Everything
 * here is side-effect free so the merge rules can be unit-tested.
 */

/** One listen, trimmed to what the dashboard needs (~250 bytes). */
export interface StoredListen {
  /** `listened_at`, unix seconds. */
  ts: number;
  /** Recording MSID: needed to delete the listen, part of its identity. */
  msid: string | null;
  track: string;
  artist: string;
  release: string | null;
  recordingMbid: string | null;
  releaseMbid: string | null;
  releaseGroupMbid: string | null;
  artistMbids: string[];
  durationMs: number | null;
  caaReleaseMbid: string | null;
  caaId: string | null;
  /** `additional_info.submission_client` (absent in older cache files). */
  client?: string | null;
}

export interface HistoryFile {
  version: 1;
  user: string;
  /** Sorted newest first, no duplicates. */
  listens: StoredListen[];
  /** True once the backwards walk reached the first listen ever. */
  complete: boolean;
  /** When the newest listens were last fetched (unix ms), or null. */
  syncedAt: number | null;
  /**
   * Listens the owner deleted recently. ListenBrainz removes listens in a
   * scheduled batch, so a top-up can still return one for a while: these
   * keep it out until ListenBrainz has caught up (absent in older files).
   */
  deleted?: Tombstone[];
  /**
   * Set while a full re-walk runs: the `max_ts` cursor of its next page.
   * The re-walk catches listens imported later with old dates (a
   * Last.fm import, say), which the top-up never sees.
   */
  rewalkFrom?: number | null;
  /** When the cached count was last compared with ListenBrainz's (unix ms). */
  countCheckedAt?: number | null;
}

/** A deleted listen, remembered for `TOMBSTONE_TTL_MS`. */
export interface Tombstone {
  ts: number;
  msid: string;
  /** When it was deleted here (unix ms). */
  at: number;
}

/** ListenBrainz usually runs deletions within the hour; keep two days. */
export const TOMBSTONE_TTL_MS = 48 * 3_600_000;

export const HISTORY_VERSION = 1 as const;

export function emptyHistory(user: string): HistoryFile {
  return { version: HISTORY_VERSION, user, listens: [], complete: false, syncedAt: null };
}

/** Minimal shape of a ListenBrainz listen this module reads. */
export interface RawListen {
  listened_at: number;
  recording_msid?: string | null;
  track_metadata: {
    track_name: string;
    artist_name: string;
    release_name?: string | null;
    additional_info?: {
      recording_msid?: unknown;
      recording_mbid?: string | null;
      release_mbid?: string | null;
      release_group_mbid?: string | null;
      artist_mbids?: string[] | null;
      duration_ms?: number;
    } & Record<string, unknown>;
    mbid_mapping?: {
      recording_mbid?: string | null;
      release_mbid?: string | null;
      artist_mbids?: string[] | null;
      caa_id?: number | string | null;
      caa_release_mbid?: string | null;
    } & Record<string, unknown>;
  };
}

export function toStoredListen(l: RawListen): StoredListen {
  const m = l.track_metadata;
  const info = m.additional_info ?? {};
  const map = m.mbid_mapping ?? {};
  const infoMsid = typeof info.recording_msid === "string" ? info.recording_msid : null;
  const artistMbids = map.artist_mbids?.length ? map.artist_mbids : (info.artist_mbids ?? []);
  return {
    ts: l.listened_at,
    msid: l.recording_msid ?? infoMsid,
    track: m.track_name,
    artist: m.artist_name,
    release: m.release_name ?? null,
    // The mapper's MBIDs win over what the scrobbler sent: they are the
    // ones ListenBrainz uses for its own stats.
    recordingMbid: map.recording_mbid ?? info.recording_mbid ?? null,
    releaseMbid: map.release_mbid ?? info.release_mbid ?? null,
    releaseGroupMbid: info.release_group_mbid ?? null,
    artistMbids: [...artistMbids],
    durationMs: typeof info.duration_ms === "number" ? info.duration_ms : null,
    caaReleaseMbid: map.caa_release_mbid ?? null,
    caaId: map.caa_id == null ? null : String(map.caa_id),
    client: typeof info.submission_client === "string" ? info.submission_client : null,
  };
}

/** Identity of a listen: same second + same recording = same listen. */
export function listenKey(l: Pick<StoredListen, "ts" | "msid" | "track" | "artist">): string {
  return `${l.ts}|${l.msid ?? `${l.artist}\u0000${l.track}`}`;
}

/** Merge listens into a sorted, de-duplicated list (newest first). */
export function mergeListens(
  existing: StoredListen[],
  incoming: StoredListen[],
): StoredListen[] {
  if (incoming.length === 0) return existing;
  // A placeholder (msid null, stored after a correction before
  // ListenBrainz had filed the copy) is replaced by the real listen.
  const real = new Set(
    incoming.filter((l) => l.msid !== null).map((l) => `${l.ts}\u0000${foldName(l.artist)}\u0000${foldName(l.track)}`),
  );
  const byKey = new Map<string, StoredListen>();
  for (const l of existing) {
    if (l.msid === null && real.has(`${l.ts}\u0000${foldName(l.artist)}\u0000${foldName(l.track)}`)) continue;
    byKey.set(listenKey(l), l);
  }
  // Incoming wins: a re-fetched listen may carry a fresher MBID mapping.
  for (const l of incoming) byKey.set(listenKey(l), l);
  return [...byKey.values()].sort((a, b) => b.ts - a.ts);
}

const foldName = (s: string) => s.normalize("NFKC").replace(/\s+/g, " ").trim().toLowerCase();

/** A listen the owner added (a correction), kept until syncs have it. */
export interface Insert {
  listen: StoredListen;
  /** Unix ms. */
  at: number;
}

/**
 * Re-add the owner's recent inserts to a list a sync built from its own
 * copy of the file (which may predate them). Expired inserts are
 * dropped; run `withoutDeleted` afterwards so tombstones still win.
 */
export function withInserted(listens: StoredListen[], inserted: Insert[], now: number): StoredListen[] {
  const sameSlot = (l: StoredListen) => `${l.ts}\u0000${foldName(l.artist)}\u0000${foldName(l.track)}`;
  const known = new Set(listens.filter((l) => l.msid !== null).map(sameSlot));
  const live = inserted
    .filter((i) => now - i.at < TOMBSTONE_TTL_MS)
    .map((i) => i.listen)
    // A placeholder is no longer needed once the real copy is there.
    .filter((l) => l.msid !== null || !known.has(sameSlot(l)));
  return live.length === 0 ? listens : mergeListens(listens, live);
}

/** Drop one listen (after the owner deleted it on ListenBrainz). */
export function removeListen(
  listens: StoredListen[],
  target: { ts: number; msid: string },
): StoredListen[] {
  return listens.filter((l) => !(l.ts === target.ts && l.msid === target.msid));
}

/** Union of two tombstone lists, minus the expired ones. */
export function mergeTombstones(
  a: Tombstone[] | undefined,
  b: Tombstone[] | undefined,
  now: number,
): Tombstone[] {
  const byKey = new Map<string, Tombstone>();
  for (const t of [...(a ?? []), ...(b ?? [])]) {
    if (now - t.at >= TOMBSTONE_TTL_MS) continue;
    const k = `${t.ts}|${t.msid}`;
    const prev = byKey.get(k);
    if (!prev || prev.at < t.at) byKey.set(k, t);
  }
  return [...byKey.values()];
}

/** Drop every listen that has a tombstone. */
export function withoutDeleted(listens: StoredListen[], deleted: Tombstone[]): StoredListen[] {
  if (deleted.length === 0) return listens;
  const gone = new Set(deleted.map((t) => `${t.ts}|${t.msid}`));
  return listens.filter((l) => !(l.msid && gone.has(`${l.ts}|${l.msid}`)));
}

/**
 * Where the next page of the backwards walk starts: just before the
 * oldest listen we hold (`max_ts` is exclusive on ListenBrainz).
 */
export function backfillCursor(file: HistoryFile): number | null {
  if (file.rewalkFrom != null) return file.rewalkFrom;
  if (file.complete) return null;
  const oldest = file.listens.at(-1);
  return oldest ? oldest.ts : Math.floor(Date.now() / 1000) + 1;
}

/**
 * Whether a page of newest listens reached what we already hold, so
 * the top-up can stop. An empty page also stops it.
 */
export function topUpReachedCache(page: StoredListen[], newestCachedTs: number | null): boolean {
  if (page.length === 0) return true;
  if (newestCachedTs === null) return true;
  return page[page.length - 1].ts <= newestCachedTs;
}

/** How often the cached count is compared with ListenBrainz's. */
export const RECOUNT_EVERY_MS = 7 * 24 * 3_600_000;

/** Whether the weekly count comparison is due (complete history only). */
export function recountDue(file: HistoryFile, now: number): boolean {
  if (!file.complete || file.rewalkFrom != null) return false;
  return file.countCheckedAt == null || now - file.countCheckedAt >= RECOUNT_EVERY_MS;
}

/**
 * Start a full re-walk when ListenBrainz holds more listens than the
 * cache: some arrived with old dates. Fewer is normal for a while
 * (deletions ListenBrainz hasn't processed yet are already gone here).
 */
export function afterRecount(
  file: HistoryFile,
  remoteCount: number | null,
  now: number,
): HistoryFile {
  if (remoteCount === null) return file;
  const rewalk = remoteCount > file.listens.length;
  return {
    ...file,
    countCheckedAt: now,
    rewalkFrom: rewalk ? Math.floor(now / 1000) + 1 : null,
  };
}

/** One page of the backwards walk folded into the file. */
export function applyBackfillPage(file: HistoryFile, page: StoredListen[]): HistoryFile {
  if (page.length === 0) return { ...file, complete: true, rewalkFrom: null };
  const listens = mergeListens(file.listens, page);
  return file.rewalkFrom != null
    ? { ...file, listens, rewalkFrom: page[page.length - 1].ts }
    : { ...file, listens };
}

export function isStale(syncedAt: number | null, now: number, maxAgeMs: number): boolean {
  return syncedAt === null || now - syncedAt >= maxAgeMs;
}

/** Parse a cache file defensively: anything unexpected = start over. */
export function parseHistoryFile(raw: string, user: string): HistoryFile {
  try {
    const data = JSON.parse(raw) as Partial<HistoryFile>;
    if (
      data.version !== HISTORY_VERSION ||
      typeof data.user !== "string" ||
      data.user.toLowerCase() !== user.toLowerCase() ||
      !Array.isArray(data.listens)
    ) {
      return emptyHistory(user);
    }
    return {
      version: HISTORY_VERSION,
      user,
      listens: data.listens,
      complete: data.complete === true,
      syncedAt: typeof data.syncedAt === "number" ? data.syncedAt : null,
      rewalkFrom: typeof data.rewalkFrom === "number" ? data.rewalkFrom : null,
      countCheckedAt: typeof data.countCheckedAt === "number" ? data.countCheckedAt : null,
      deleted: Array.isArray(data.deleted)
        ? data.deleted.filter(
            (t): t is Tombstone =>
              !!t &&
              typeof t.ts === "number" &&
              typeof t.msid === "string" &&
              typeof t.at === "number",
          )
        : [],
    };
  } catch {
    return emptyHistory(user);
  }
}

/** Minutes between background syncs. Default 10; 0 turns the timer off. */
export const DEFAULT_SYNC_INTERVAL_MINUTES = 10;

export function parseSyncInterval(raw: string | undefined): number {
  if (raw === undefined || raw.trim() === "") return DEFAULT_SYNC_INTERVAL_MINUTES;
  const n = Number(raw);
  if (!Number.isFinite(n) || n < 0) return DEFAULT_SYNC_INTERVAL_MINUTES;
  return n;
}
