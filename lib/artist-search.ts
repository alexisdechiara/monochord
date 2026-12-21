/**
 * Artist search helpers (pure, client-safe): matching the owner's own
 * artists from the cached history, and cleaning a query before it goes
 * to MusicBrainz's search.
 */
import type { StoredListen } from "./listen-history-core.ts";

export const SEARCH_MIN = 2;
export const SEARCH_MAX = 100;

export interface OwnerArtistHit {
  name: string;
  mbid: string | null;
  count: number;
}

/** Lower-case, accents removed, spaces collapsed: "Ysé " → "yse". */
export function foldText(s: string): string {
  return s
    .normalize("NFD")
    .replace(/\p{M}+/gu, "")
    .toLowerCase()
    .replace(/œ/g, "oe")
    .replace(/æ/g, "ae")
    .replace(/ß/g, "ss")
    .replace(/\s+/g, " ")
    .trim();
}

/** The owner's artists with their play counts (primary artist of each listen). */
export function ownerArtists(listens: StoredListen[]): OwnerArtistHit[] {
  const byKey = new Map<string, OwnerArtistHit>();
  for (const l of listens) {
    const mbid = l.artistMbids[0] ?? null;
    const key = mbid ?? `n:${foldText(l.artist)}`;
    const hit = byKey.get(key);
    if (hit) hit.count++;
    else byKey.set(key, { name: l.artist, mbid, count: 1 });
  }
  return [...byKey.values()];
}

/**
 * Artists whose name contains the query (accent- and case-insensitive).
 * Names starting with it come first, then the most played.
 */
export function matchOwnerArtists(artists: OwnerArtistHit[], query: string, limit = 5): OwnerArtistHit[] {
  const q = foldText(query);
  if (q.length < SEARCH_MIN) return [];
  const scored: Array<{ a: OwnerArtistHit; prefix: boolean }> = [];
  for (const a of artists) {
    const name = foldText(a.name);
    const at = name.indexOf(q);
    if (at < 0) continue;
    scored.push({ a, prefix: at === 0 || name[at - 1] === " " });
  }
  scored.sort((x, y) => Number(y.prefix) - Number(x.prefix) || y.a.count - x.a.count);
  return scored.slice(0, limit).map((s) => s.a);
}

/** An album or a track from the owner's history, with its play count. */
export interface OwnerEntryHit {
  title: string;
  artist: string;
  mbid: string | null;
  count: number;
}

function tally(listens: StoredListen[], pick: (l: StoredListen) => { title: string | null; mbid: string | null }) {
  const byKey = new Map<string, OwnerEntryHit>();
  for (const l of listens) {
    const { title, mbid } = pick(l);
    if (!title) continue;
    const key = mbid ?? `n:${foldText(l.artist)}\u0000${foldText(title)}`;
    const hit = byKey.get(key);
    if (hit) hit.count++;
    else byKey.set(key, { title, artist: l.artist, mbid, count: 1 });
  }
  return [...byKey.values()];
}

/** The owner's albums (release groups when known) with their play counts. */
export function ownerAlbums(listens: StoredListen[]): OwnerEntryHit[] {
  return tally(listens, (l) => ({ title: l.release, mbid: l.releaseGroupMbid }));
}

/** The owner's tracks with their play counts. */
export function ownerTracks(listens: StoredListen[]): OwnerEntryHit[] {
  return tally(listens, (l) => ({ title: l.track, mbid: l.recordingMbid }));
}

/** Albums or tracks whose title contains the query; word starts first, then the most played. */
export function matchOwnerEntries(entries: OwnerEntryHit[], query: string, limit = 3): OwnerEntryHit[] {
  const q = foldText(query);
  if (q.length < SEARCH_MIN) return [];
  const scored: Array<{ e: OwnerEntryHit; prefix: boolean }> = [];
  for (const e of entries) {
    const title = foldText(e.title);
    const at = title.indexOf(q);
    if (at < 0) continue;
    scored.push({ e, prefix: at === 0 || title[at - 1] === " " });
  }
  scored.sort((x, y) => Number(y.prefix) - Number(x.prefix) || y.e.count - x.e.count);
  return scored.slice(0, limit).map((s) => s.e);
}

/** Profile pages the search can jump to, matched on their translated names. */
export const SEARCH_PAGES = [
  { key: "overview", href: "/" },
  { key: "listens", href: "/listens" },
  { key: "stats", href: "/stats" },
  { key: "loves", href: "/loves" },
  { key: "relations", href: "/relations" },
] as const;

/** Pages whose name (or short name) contains the query; 1 character is enough. */
export function matchPages<T extends { names: string[] }>(pages: readonly T[], query: string): T[] {
  const q = foldText(query);
  if (!q) return [];
  return pages.filter((p) => p.names.some((n) => foldText(n).includes(q)));
}

/** A typed query, checked: trimmed, 2–100 characters, else null. */
export function parseSearchQuery(raw: string | null): string | null {
  const q = (raw ?? "").replace(/\s+/g, " ").trim();
  return q.length >= SEARCH_MIN && q.length <= SEARCH_MAX ? q : null;
}

/** Escape Lucene's special characters so a typed name is searched as text. */
export function escapeLucene(q: string): string {
  return q.replace(/([+\-!(){}[\]^"~*?:\\/]|&&|\|\|)/g, "\\$1");
}
