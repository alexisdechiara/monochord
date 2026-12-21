/**
 * The three measures of the /stats activity card (listens, distinct
 * artists, listening time), per bucket and in total, for the period and
 * the one before it. Pure and client-safe.
 */
import type { StoredListen } from "./listen-history-core.ts";
import { artistKey } from "./listen-identity.ts";
import { ESTIMATED_TRACK_MS } from "./listening-records.ts";

export const ACTIVITY_METRICS = ["listens", "artists", "hours"] as const;
export type ActivityMetric = (typeof ACTIVITY_METRICS)[number];

export interface MetricSeries {
  /** One value per bucket, oldest first. */
  values: number[];
  /** Whole-period value (for artists: distinct over the period, not a sum). */
  total: number;
}

export type ActivityMetrics = Record<ActivityMetric, MetricSeries>;

/**
 * Measures `listens` over `buckets` ([start, end) unix seconds, oldest
 * first). Listening time is in hours; a listen without a duration counts
 * `ESTIMATED_TRACK_MS`.
 */
export function activityMetrics(
  listens: readonly StoredListen[],
  buckets: ReadonlyArray<{ start: number; end: number }>,
): ActivityMetrics {
  const n = buckets.length;
  const counts = new Array<number>(n).fill(0);
  const ms = new Array<number>(n).fill(0);
  const artists = Array.from({ length: n }, () => new Set<string>());
  const allArtists = new Set<string>();
  for (const l of listens) {
    let lo = 0;
    let hi = n - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (buckets[mid].start <= l.ts) lo = mid;
      else hi = mid - 1;
    }
    const b = buckets[lo];
    if (!b || l.ts < b.start || l.ts >= b.end) continue;
    counts[lo]++;
    ms[lo] += l.durationMs && l.durationMs > 0 ? l.durationMs : ESTIMATED_TRACK_MS;
    const key = artistKey(l);
    artists[lo].add(key);
    allArtists.add(key);
  }
  const hours = ms.map((v) => Math.round((v / 3_600_000) * 10) / 10);
  return {
    listens: { values: counts, total: counts.reduce((a, b) => a + b, 0) },
    artists: { values: artists.map((s) => s.size), total: allArtists.size },
    hours: { values: hours, total: Math.round((ms.reduce((a, b) => a + b, 0) / 3_600_000) * 10) / 10 },
  };
}
