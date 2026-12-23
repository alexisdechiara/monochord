/**
 * The owner's listening of one album, computed from the cached history
 * (`lib/listen-history.ts`). Pure and client-safe.
 *
 * A listen is on the album when its release-group MBID matches, or its
 * release is one of the album's editions; a listen that names neither
 * falls back to the album and artist names, so unmapped ones still count.
 */
import { belongsTo } from "./artist-owner-stats.ts";
import { lastTwelveMonths, type MonthSlot } from "./last-months.ts";
import { artistKey, foldName, nameFolder } from "./listen-identity.ts";
import type { StoredListen } from "./listen-history-core.ts";
import { SESSION_GAP_SECONDS } from "./listens-query.ts";
import { makeLocalizer } from "./overview-stats.ts";

export interface AlbumIdentity {
  /** Release-group MBID. */
  mbid: string;
  title: string;
  /** Primary credited artist; no MBID for one MusicBrainz doesn't name. */
  artist: { mbid: string | null; name: string };
  /** Known editions of the album. */
  releaseMbids: readonly string[];
}

export interface AlbumTrack {
  /** Recording MBID. */
  mbid: string | null;
  title: string;
  lengthMs: number | null;
}

export interface OtherAlbum {
  title: string;
  mbid: string | null;
  releaseMbid: string | null;
  count: number;
}

export interface AlbumOwnerStats {
  count: number;
  /** 1 = the owner's most played album (all time). */
  rank: number;
  /** Share of the owner's listens of the artist, 0-1; null when unknown. */
  artistShare: number | null;
  firstTs: number;
  firstTrack: { name: string; mbid: string | null };
  lastTs: number;
  /** Every year from the first listen to now, oldest first. */
  years: Array<{ year: number; count: number }>;
  months: MonthSlot[];
}

/** Players don't report tracks this short, so a full listen can't need them. */
const MIN_REPORTED_MS = 30_000;
/** A single or a two-track release has no "whole album" to speak of. */
const MIN_ALBUM_TRACKS = 3;

/** Tells whether a listen is on the album. */
export function albumMatcher(album: AlbumIdentity): (l: StoredListen) => boolean {
  const fold = nameFolder();
  const title = foldName(album.title);
  const { mbid, name } = album.artist;
  const folded = foldName(name);
  const editions = new Set(album.releaseMbids);
  return (l) => {
    if (l.releaseGroupMbid) return l.releaseGroupMbid === album.mbid;
    if (l.releaseMbid && editions.has(l.releaseMbid)) return true;
    if (!l.release || fold(l.release) !== title) return false;
    return mbid ? belongsTo(l, { mbid, name }) : fold(l.artist) === folded;
  };
}

const albumKey = (l: StoredListen, fold: (name: string) => string) =>
  l.releaseGroupMbid ?? (l.release ? `${artistKey(l)}|${fold(l.release)}` : null);

export function albumOwnerStats(
  listens: readonly StoredListen[],
  album: AlbumIdentity,
  now: number,
  timeZone: string,
): AlbumOwnerStats | null {
  const onAlbum = albumMatcher(album);
  const fold = nameFolder();
  const mine: StoredListen[] = [];
  const others = new Map<string, number>();
  let ofArtist = 0;
  for (const l of listens) {
    if (album.artist.mbid && belongsTo(l, { mbid: album.artist.mbid, name: album.artist.name })) ofArtist++;
    if (onAlbum(l)) mine.push(l);
    else {
      const key = albumKey(l, fold);
      if (key) others.set(key, (others.get(key) ?? 0) + 1);
    }
  }
  if (mine.length === 0) return null;

  // The history is newest first.
  const last = mine[0];
  const first = mine[mine.length - 1];
  const local = makeLocalizer(timeZone);
  const from = local(first.ts).y;
  const years = Array.from({ length: Math.max(1, local(now).y - from + 1) }, (_, i) => ({ year: from + i, count: 0 }));
  for (const l of mine) {
    const slot = years[local(l.ts).y - from];
    if (slot) slot.count++;
  }

  return {
    count: mine.length,
    rank: 1 + [...others.values()].filter((c) => c > mine.length).length,
    artistShare: ofArtist > 0 ? Math.min(1, mine.length / ofArtist) : null,
    firstTs: first.ts,
    firstTrack: { name: first.track, mbid: first.recordingMbid },
    lastTs: last.ts,
    years,
    months: lastTwelveMonths(mine.map((l) => l.ts), now, timeZone),
  };
}

/** Index of the album track a listen played, or -1. */
function trackMatcher(tracks: readonly AlbumTrack[]): (l: StoredListen) => number {
  const byMbid = new Map<string, number>();
  const byTitle = new Map<string, number>();
  tracks.forEach((t, i) => {
    if (t.mbid && !byMbid.has(t.mbid)) byMbid.set(t.mbid, i);
    const title = foldName(t.title);
    if (!byTitle.has(title)) byTitle.set(title, i);
  });
  // The title too: another edition holds another recording of the track.
  return (l) => (l.recordingMbid ? byMbid.get(l.recordingMbid) : undefined) ?? byTitle.get(foldName(l.track)) ?? -1;
}

/** The owner's listens of each track, on this album, in track order. */
export function albumTrackCounts(
  listens: readonly StoredListen[],
  album: AlbumIdentity,
  tracks: readonly AlbumTrack[],
): number[] {
  const counts = tracks.map(() => 0);
  const match = trackMatcher(tracks);
  const onAlbum = albumMatcher(album);
  for (const l of listens) {
    if (!onAlbum(l)) continue;
    const i = match(l);
    if (i >= 0) counts[i]++;
  }
  return counts;
}

/**
 * How many times the owner heard the whole album: every track, in any
 * order, within one session. Null when the album is too short to say.
 */
export function fullAlbumListens(
  listens: readonly StoredListen[],
  album: AlbumIdentity,
  tracks: readonly AlbumTrack[],
): { count: number; lastTs: number | null } | null {
  const needed = new Set<number>();
  tracks.forEach((t, i) => {
    if (t.lengthMs === null || t.lengthMs >= MIN_REPORTED_MS) needed.add(i);
  });
  const match = trackMatcher(tracks);
  // Two tracks with one title or recording can't be told apart: the first stands for both.
  for (const i of [...needed]) {
    const t = tracks[i];
    const at = tracks.findIndex((o) => (o.mbid !== null && o.mbid === t.mbid) || foldName(o.title) === foldName(t.title));
    if (at !== i && needed.has(at)) needed.delete(i);
  }
  if (needed.size < MIN_ALBUM_TRACKS) return null;

  const onAlbum = albumMatcher(album);
  let count = 0;
  let lastTs: number | null = null;
  let heard = new Set<number>();
  let prevTs: number | null = null;
  for (let i = listens.length - 1; i >= 0; i--) {
    const l = listens[i];
    if (prevTs !== null && l.ts - prevTs > SESSION_GAP_SECONDS) heard = new Set();
    prevTs = l.ts;
    if (!onAlbum(l)) continue;
    const at = match(l);
    if (!needed.has(at)) continue;
    heard.add(at);
    if (heard.size === needed.size) {
      count++;
      lastTs = l.ts;
      heard = new Set();
    }
  }
  return { count, lastTs };
}

/** The artist's other albums the owner has played, most played first. */
export function otherAlbumsOf(
  listens: readonly StoredListen[],
  album: AlbumIdentity,
  limit = 4,
): OtherAlbum[] {
  const artistMbid = album.artist.mbid;
  if (!artistMbid) return [];
  const onAlbum = albumMatcher(album);
  const fold = nameFolder();
  const albums = new Map<string, OtherAlbum>();
  for (const l of listens) {
    // Primary artist only: a guest spot isn't one of their albums.
    if (!l.release || artistKey(l) !== artistMbid || onAlbum(l)) continue;
    const key = albumKey(l, fold)!;
    const row = albums.get(key);
    if (row) row.count++;
    else albums.set(key, { title: l.release, mbid: l.releaseGroupMbid, releaseMbid: l.caaReleaseMbid ?? l.releaseMbid, count: 1 });
  }
  return [...albums.values()].sort((a, b) => b.count - a.count || a.title.localeCompare(b.title)).slice(0, limit);
}
