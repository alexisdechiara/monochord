/**
 * Pure helpers for the overview's world map (client-safe): shade level
 * of a country from its artist count, and the rows the card lists.
 */

/**
 * 0 (no artist) to 4. Log scale: one country with 300 artists shouldn't
 * leave every other country at the palest shade.
 */
export function mapLevel(count: number, max: number): 0 | 1 | 2 | 3 | 4 {
  if (count <= 0 || max <= 0) return 0;
  if (max === 1) return 4;
  const r = Math.log1p(count) / Math.log1p(max);
  return Math.min(4, Math.max(1, Math.ceil(r * 4))) as 1 | 2 | 3 | 4;
}

export interface CountryRow {
  /** ISO 3166-1 alpha-3. */
  country: string;
  artists: number;
  listens: number | null;
}

/** Rows by artist count, then listens, then code; bad rows dropped, duplicates merged. */
export function countryRows(
  entries: ReadonlyArray<{ country: string; artist_count: number; listen_count?: number }>,
): CountryRow[] {
  const by = new Map<string, CountryRow>();
  for (const e of entries) {
    const code = e.country?.toUpperCase();
    if (!code || !/^[A-Z]{3}$/.test(code) || !(e.artist_count > 0)) continue;
    const row = by.get(code) ?? { country: code, artists: 0, listens: null };
    row.artists += e.artist_count;
    if (typeof e.listen_count === "number") row.listens = (row.listens ?? 0) + e.listen_count;
    by.set(code, row);
  }
  return [...by.values()].sort(
    (a, b) => b.artists - a.artists || (b.listens ?? 0) - (a.listens ?? 0) || a.country.localeCompare(b.country),
  );
}
