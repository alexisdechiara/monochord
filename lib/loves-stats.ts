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
