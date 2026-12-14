/**
 * Pure helpers for the Loves page: most-loved artists and the
 * "by artist" grouping. Kept apart from `lib/loves.ts` (server-only)
 * so they can be unit-tested.
 */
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

/** How many loves to show: `show` param clamped to [step, max], in steps. */
export function parseShow(raw: string | undefined, step = 24, max = 480): number {
  const n = Math.floor(Number(raw));
  if (!Number.isFinite(n) || n <= step) return step;
  return Math.min(max, Math.ceil(n / step) * step);
}
