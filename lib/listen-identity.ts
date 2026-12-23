/**
 * One identity per artist, album and track across the history.
 *
 * The same artist often arrives with and without MBIDs: a player maps
 * the listen to MusicBrainz, ListenBrainz's Last.fm importer doesn't
 * (seen live: "Pomme" 100 times with its MBID, 183 times without).
 * Grouping by `artistMbids[0] ?? name` then shows two "Pomme" in every
 * top, splits the counts and breaks every comparison built on them.
 *
 * `unifyIdentities` fills the missing MBIDs from the other listens of
 * the same name, so every consumer (tops, header, artist page, search,
 * share cards) groups them together. Nothing is written back to disk.
 * A name is only filled when its MBID-tagged listens agree on one MBID
 * (at least 90% of them): two artists sharing a name stay apart.
 * Pure and client-safe.
 */
import type { StoredListen } from "./listen-history-core.ts";

/** Case-, accent- and spacing-insensitive form of a name. */
export function foldName(s: string): string {
  return s
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .normalize("NFKC")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

/** `foldName` that remembers: a history repeats few names many times. */
export function nameFolder(): (name: string) => string {
  const seen = new Map<string, string>();
  return (name) => {
    let folded = seen.get(name);
    if (folded === undefined) seen.set(name, (folded = foldName(name)));
    return folded;
  };
}

/**
 * Grouping key of a listen's artist: its first MBID, else its folded
 * name. Run over unified listens (`unifyIdentities`), so an artist
 * heard with and without MBID lands on the same key.
 */
export function artistKey(l: Pick<StoredListen, "artist" | "artistMbids">): string {
  return l.artistMbids[0] ?? `n:${foldName(l.artist)}`;
}

const AGREEMENT = 0.9;

/** Counts which MBID each name carries; the newest metadata per MBID is kept. */
class Votes<T> {
  private rows = new Map<string, { total: number; per: Map<string, { n: number; extra: T }> }>();
  add(key: string, id: string, extra: T) {
    const row = this.rows.get(key) ?? { total: 0, per: new Map<string, { n: number; extra: T }>() };
    const cur = row.per.get(id);
    // Listens are newest first: the first extra seen is the newest.
    row.per.set(id, { n: (cur?.n ?? 0) + 1, extra: cur ? cur.extra : extra });
    row.total++;
    this.rows.set(key, row);
  }
  winner(key: string): { id: string; extra: T } | null {
    const row = this.rows.get(key);
    if (!row) return null;
    let best: { id: string; n: number; extra: T } | null = null;
    for (const [id, v] of row.per) if (!best || v.n > best.n) best = { id, ...v };
    return best && best.n / row.total >= AGREEMENT ? best : null;
  }
}

interface AlbumExtra {
  releaseMbid: string | null;
  caaReleaseMbid: string | null;
  caaId: string | null;
}

export function unifyIdentities(listens: StoredListen[]): StoredListen[] {
  const artists = new Votes<null>();
  const albums = new Votes<AlbumExtra>();
  const tracks = new Votes<null>();
  for (const l of listens) {
    const a = foldName(l.artist);
    // Only single-artist credits name an artist on their own: "Angèle,
    // Justice" must not teach that "Angèle, Justice" is Angèle.
    if (l.artistMbids.length === 1) artists.add(a, l.artistMbids[0], null);
    if (l.release && l.releaseGroupMbid) {
      albums.add(`${a}\u0000${foldName(l.release)}`, l.releaseGroupMbid, {
        releaseMbid: l.releaseMbid,
        caaReleaseMbid: l.caaReleaseMbid,
        caaId: l.caaId,
      });
    }
    if (l.recordingMbid) tracks.add(`${a}\u0000${foldName(l.track)}`, l.recordingMbid, null);
  }

  let changed = false;
  const out = listens.map((l) => {
    const a = foldName(l.artist);
    let next = l;
    if (l.artistMbids.length === 0) {
      const w = artists.winner(a);
      if (w) next = { ...next, artistMbids: [w.id] };
    }
    if (!l.releaseGroupMbid && l.release) {
      const w = albums.winner(`${a}\u0000${foldName(l.release)}`);
      if (w) {
        next = {
          ...next,
          releaseGroupMbid: w.id,
          releaseMbid: next.releaseMbid ?? w.extra.releaseMbid,
          caaReleaseMbid: next.caaReleaseMbid ?? w.extra.caaReleaseMbid,
          caaId: next.caaId ?? w.extra.caaId,
        };
      }
    }
    if (!l.recordingMbid) {
      const w = tracks.winner(`${a}\u0000${foldName(l.track)}`);
      if (w) next = { ...next, recordingMbid: w.id };
    }
    if (next !== l) changed = true;
    return next;
  });
  return changed ? out : listens;
}
