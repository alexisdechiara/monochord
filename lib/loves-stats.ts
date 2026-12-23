/**
 * Pure helpers for the Loves page: most-loved artists and the
 * "by artist" grouping. Kept apart from `lib/loves.ts` (server-only)
 * so they can be unit-tested.
 */
import { nameFolder } from "./listen-identity.ts";

export interface LoveRow {
  artistName: string;
  artistMbid: string | null;
}

const fold = (s: string) => s.normalize("NFKD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();

export interface LovedArtist {
  name: string;
  mbid: string | null;
  count: number;
  /** Share of the loves counted, 0–1. */
  share: number;
}

/** Artists by number of loved tracks, ties by name. */
export function mostLovedArtists(rows: LoveRow[], limit = 10): LovedArtist[] {
  const tally = new Map<string, { name: string; mbid: string | null; count: number }>();
  for (const r of rows) {
    const k = r.artistMbid ?? fold(r.artistName);
    const t = tally.get(k);
    if (t) t.count++;
    else tally.set(k, { name: r.artistName, mbid: r.artistMbid, count: 1 });
  }
  const total = rows.length || 1;
  return [...tally.values()]
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name))
    .slice(0, limit)
    .map((a) => ({ ...a, share: a.count / total }));
}

/** Rows grouped by artist (most-loved artist first), keeping row order inside. */
export function groupLovesByArtist<T extends LoveRow>(rows: T[]): Array<{ name: string; mbid: string | null; rows: T[] }> {
  const groups = new Map<string, { name: string; mbid: string | null; rows: T[] }>();
  for (const r of rows) {
    const k = r.artistMbid ?? fold(r.artistName);
    const g = groups.get(k);
    if (g) g.rows.push(r);
    else groups.set(k, { name: r.artistName, mbid: r.artistMbid, rows: [r] });
  }
  return [...groups.values()].sort((a, b) => b.rows.length - a.rows.length || a.name.localeCompare(b.name));
}

/** Gives rows without an artist MBID the one another row has for the same name, so an artist is counted once. */
export function withKnownArtists<T extends LoveRow>(rows: T[]): T[] {
  const known = new Map<string, string>();
  for (const r of rows) {
    const k = fold(r.artistName);
    if (r.artistMbid && !known.has(k)) known.set(k, r.artistMbid);
  }
  return rows.map((r) => (r.artistMbid ? r : { ...r, artistMbid: known.get(fold(r.artistName)) ?? null }));
}

/**
 * The listen each love is about, for loves ListenBrainz can't describe. Same order as `loves`; null when the history doesn't have it.
 */
export function listensOfLoves<L extends { recordingMbid: string | null; msid: string | null }>(
  loves: ReadonlyArray<{ recording_mbid?: string | null; recording_msid?: string | null }>,
  listens: readonly L[],
): Array<L | null> {
  const wanted = new Set(loves.flatMap((f) => [f.recording_mbid, f.recording_msid]).filter(Boolean));
  const found = new Map<string, L>();
  for (const l of listens) {
    for (const id of [l.recordingMbid, l.msid]) {
      if (id && wanted.has(id) && !found.has(id)) found.set(id, l);
    }
  }
  return loves.map((f) => found.get(f.recording_mbid ?? "") ?? found.get(f.recording_msid ?? "") ?? null);
}

/** How many loves to show: `show` param clamped to [step, max], in steps. */
export function parseShow(raw: string | undefined, step = 24, max = 480): number {
  const n = Math.floor(Number(raw));
  if (!Number.isFinite(n) || n <= step) return step;
  return Math.min(max, Math.ceil(n / step) * step);
}

/** Rows by calendar year in the display time zone, keeping their order (newest first). */
export function groupLovesByYear<T extends { lovedAt: number }>(
  rows: T[],
  timeZone: string,
): Array<{ year: number; rows: T[] }> {
  const yearOf = new Intl.DateTimeFormat("en-US", { year: "numeric", timeZone });
  const groups = new Map<number, T[]>();
  for (const r of rows) {
    const year = Number(yearOf.format(r.lovedAt * 1000));
    const group = groups.get(year);
    if (group) group.push(r);
    else groups.set(year, [r]);
  }
  return [...groups].map(([year, of]) => ({ year, rows: of })).sort((a, b) => b.year - a.year);
}

const MONTH = 30.44 * 86_400;
/** Not heard for this long: the love is forgotten. */
export const FORGOTTEN_MONTHS = 6;

export interface ForgottenLove<T> {
  love: T;
  /** Whole months since the last listen. */
  months: number;
}

/**
 * Loved tracks the owner stopped playing: heard before, but not for six
 * months. The most played ones are kept, longest silence first. A love
 * the history doesn't have is left out: nothing says when it was heard.
 */
export function forgottenLoves<T extends LoveRow & { trackName: string; recordingMbid: string | null }>(
  loves: T[],
  listens: ReadonlyArray<{ ts: number; track: string; artist: string; recordingMbid: string | null }>,
  now: number,
  limit = 3,
): ForgottenLove<T>[] {
  const foldOnce = nameFolder();
  const nameKey = (artist: string, track: string) => `${foldOnce(artist)}\u0000${foldOnce(track)}`;
  const heard = new Map<string, { last: number; count: number }>();
  const keysOf = (l: T) => [l.recordingMbid, nameKey(l.artistName, l.trackName)].filter((k) => k !== null);
  for (const love of loves) for (const k of keysOf(love)) heard.set(k, { last: 0, count: 0 });
  for (const l of listens) {
    // By name too: the same song may be played from another release.
    for (const k of [l.recordingMbid, nameKey(l.artist, l.track)]) {
      const h = k ? heard.get(k) : undefined;
      if (!h) continue;
      h.count++;
      if (l.ts > h.last) h.last = l.ts;
    }
  }
  return loves
    .flatMap((love) => {
      const found = keysOf(love).map((k) => heard.get(k)!);
      const last = Math.max(...found.map((h) => h.last));
      const months = Math.floor((now - last) / MONTH);
      if (last === 0 || months < FORGOTTEN_MONTHS) return [];
      return [{ love, months, count: Math.max(...found.map((h) => h.count)) }];
    })
    .sort((a, b) => b.count - a.count || b.months - a.months)
    .slice(0, limit)
    .sort((a, b) => b.months - a.months)
    .map(({ love, months }) => ({ love, months }));
}
