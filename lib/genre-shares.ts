/**
 * Pure helper for the genre bar: ListenBrainz's `genre-activity` gives
 * listens per (genre, hour); this sums the hours. Client-safe.
 */
export interface GenreEntry {
  genre: string;
  hour: number;
  listen_count: number;
}

export interface GenreShare {
  genre: string;
  share: number;
  /** The "other genres" bucket. */
  other: boolean;
}

/** Genres summed over the hours of `genre-activity`, top 5 + "other". */
export function genreShares(entries: GenreEntry[], top = 5): GenreShare[] {
  const totals = new Map<string, number>();
  for (const e of entries) totals.set(e.genre, (totals.get(e.genre) ?? 0) + e.listen_count);
  const sum = [...totals.values()].reduce((s, n) => s + n, 0);
  if (sum === 0) return [];
  const sorted = [...totals.entries()].sort((a, b) => b[1] - a[1]);
  const head = sorted.slice(0, top).map(([genre, n]) => ({ genre, share: n / sum, other: false }));
  const rest = sorted.slice(top).reduce((s, [, n]) => s + n, 0);
  return rest > 0 ? [...head, { genre: "", share: rest / sum, other: true }] : head;
}

