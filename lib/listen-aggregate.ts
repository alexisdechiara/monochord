/**
 * Top artists / albums / tracks computed from the cached history
 * (`lib/listen-history.ts`) over a time window. Pure and client-safe.
 *
 * Used where ListenBrainz's own stats lag behind (they are computed in
 * daily batches, and "week" means the previous calendar week), such as
 * "On repeat this week" on the overview.
 *
 * Output rows use the same field names as ListenBrainz's stats payloads
 * so the existing row components render them unchanged.
 */
import type { StoredListen } from "./listen-history-core.ts";
import { artistKey } from "./listen-identity.ts";

export interface ArtistTop {
  artist_name: string;
  artist_mbid: string | null;
  listen_count: number;
}

export interface AlbumTop {
  release_group_name: string;
  release_group_mbid: string | null;
  artist_name: string;
  artist_mbids: string[];
  listen_count: number;
  caa_id: string | null;
  caa_release_mbid: string | null;
}

export interface TrackTop {
  track_name: string;
  recording_mbid: string | null;
  artist_name: string;
  artist_mbids: string[];
  release_mbid: string | null;
  listen_count: number;
  caa_id: string | null;
  caa_release_mbid: string | null;
}

export interface WindowTops {
  listenCount: number;
  artists: ArtistTop[];
  albums: AlbumTop[];
  tracks: TrackTop[];
}

const norm = (s: string) => s.trim().toLowerCase();

function top<T extends { listen_count: number }>(
  listens: StoredListen[],
  keyOf: (l: StoredListen) => string | null,
  make: (l: StoredListen) => T,
  limit: number,
): T[] {
  const rows = new Map<string, T>();
  // Listens are newest first, so each row keeps its newest metadata
  // and ties keep the most recently played first.
  for (const l of listens) {
    const key = keyOf(l);
    if (key === null) continue;
    const row = rows.get(key);
    if (row) row.listen_count++;
    else rows.set(key, make(l));
  }
  return [...rows.values()]
    .map((r, order) => ({ r, order }))
    .sort((a, b) => b.r.listen_count - a.r.listen_count || a.order - b.order)
    .slice(0, limit)
    .map(({ r }) => r);
}

/** Tops over listens with `ts >= sinceTs` (unix seconds). */
export function topsSince(listens: StoredListen[], sinceTs: number, limit = 5): WindowTops {
  // Newest first: stop at the first listen older than the window.
  const end = listens.findIndex((l) => l.ts < sinceTs);
  return topsOf(end === -1 ? listens : listens.slice(0, end), limit);
}

/** Tops over a list of listens (newest first). */
export function topsOf(inWindow: StoredListen[], limit = 5): WindowTops {
  return {
    listenCount: inWindow.length,
    artists: top(
      inWindow,
      artistKey,
      (l) => ({
        artist_name: l.artist,
        artist_mbid: l.artistMbids[0] ?? null,
        listen_count: 1,
      }),
      limit,
    ),
    albums: top(
      inWindow,
      (l) =>
        l.releaseGroupMbid ?? (l.release ? `n:${norm(l.artist)}\u0000${norm(l.release)}` : null),
      (l) => ({
        release_group_name: l.release ?? "",
        release_group_mbid: l.releaseGroupMbid,
        artist_name: l.artist,
        artist_mbids: l.artistMbids,
        listen_count: 1,
        caa_id: l.caaId,
        caa_release_mbid: l.caaReleaseMbid,
      }),
      limit,
    ),
    tracks: top(
      inWindow,
      (l) => l.recordingMbid ?? `n:${norm(l.artist)}\u0000${norm(l.track)}`,
      (l) => ({
        track_name: l.track,
        recording_mbid: l.recordingMbid,
        artist_name: l.artist,
        artist_mbids: l.artistMbids,
        release_mbid: l.releaseMbid,
        listen_count: 1,
        caa_id: l.caaId,
        caa_release_mbid: l.caaReleaseMbid,
      }),
      limit,
    ),
  };
}

/** Current unix time in seconds (kept out of components for render purity rules). */
export function nowSeconds(): number {
  return Math.floor(Date.now() / 1000);
}
