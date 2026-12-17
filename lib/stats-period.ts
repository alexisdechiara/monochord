/**
 * Periods of the /stats page and every number it computes from the
 * cached history: one window, so the activity total, the tops, the
 * hours and the week grid all count the same listens.
 *
 * ListenBrainz's own statistics are only used for what the history
 * can't know (genres, artist countries); `lbRangeOf` picks the closest
 * ListenBrainz range and the card says which one it is.
 *
 * Pure and client-safe.
 */
import type { StoredListen } from "./listen-history-core.ts";
import type { StatRange } from "./types/stat-range.ts";
import { artistKey } from "./listen-identity.ts";
import { localMidnight, statWindow, type StatWindow } from "./stats-history.ts";
import { makeLocalizer } from "./overview-stats.ts";

export const MAIN_PERIODS = ["this_month", "this_year", "12m", "all_time"] as const;
export const OTHER_PERIODS = ["this_week", "week", "month", "year"] as const;
export const STATS_PERIODS = [...MAIN_PERIODS, ...OTHER_PERIODS] as const;
export type StatsPeriod = (typeof STATS_PERIODS)[number];
export const DEFAULT_PERIOD: StatsPeriod = "this_year";

/** Accepts the old `?range=` values too, so shared links keep working. */
/** Cookie keeping the last period the visitor picked on /stats (one year). */
export const PERIOD_COOKIE = "monochord-stats-period";

export function parsePeriod(value: string | undefined): StatsPeriod {
  return (STATS_PERIODS as readonly string[]).includes(value ?? "")
    ? (value as StatsPeriod)
    : DEFAULT_PERIOD;
}

/** Closest ListenBrainz range, for the cards ListenBrainz computes. */
export function lbRangeOf(p: StatsPeriod): StatRange {
  return p === "12m" ? "this_year" : p;
}

export interface PeriodWindow extends StatWindow {
  /** False when the history doesn't reach back over the whole previous window. */
  hasPrevious: boolean;
}

function monthStart(y: number, m: number, timeZone: string): number {
  const yy = y + Math.floor((m - 1) / 12);
  const mm = ((((m - 1) % 12) + 12) % 12) + 1;
  return localMidnight({ y: yy, m: mm, d: 1 }, timeZone);
}

/**
 * The period's window in the display time zone, and the one before it.
 * "12m" is the current month and the 11 before it (as on the
 * overview); "all_time" starts at the oldest listen and compares the
 * last 12 months with the 12 before.
 */
export function periodWindow(
  p: StatsPeriod,
  now: number,
  timeZone: string,
  oldest: number | null,
): PeriodWindow {
  let w: StatWindow;
  if (p === "12m") {
    const n = makeLocalizer(timeZone)(now);
    const start = monthStart(n.y, n.m - 11, timeZone);
    w = { start, end: now, prevStart: monthStart(n.y, n.m - 23, timeZone), prevEnd: start };
  } else {
    w = statWindow(p, now, timeZone);
    if (p === "all_time" && oldest !== null) w = { ...w, start: oldest };
  }
  return { ...w, hasPrevious: oldest !== null && oldest <= w.prevStart };
}

export type Granularity = "day" | "month" | "year";

export interface Bucket {
  start: number;
  end: number;
  count: number;
}

/** Days up to ~3 months, months up to 5 years, years beyond. */
export function granularityOf(start: number, end: number): Granularity {
  const days = (end - start) / 86400;
  if (days <= 93) return "day";
  if (days <= 5 * 366) return "month";
  return "year";
}

function boundaries(start: number, end: number, g: Granularity, timeZone: string): number[] {
  const local = makeLocalizer(timeZone);
  const s = local(start);
  const out: number[] = [];
  let i = 0;
  for (;;) {
    const ts =
      g === "day"
        ? localMidnight(
            (() => {
              const d = new Date(Date.UTC(s.y, s.m - 1, s.d + i));
              return { y: d.getUTCFullYear(), m: d.getUTCMonth() + 1, d: d.getUTCDate() };
            })(),
            timeZone,
          )
        : g === "month"
          ? monthStart(s.y, s.m + i, timeZone)
          : localMidnight({ y: s.y + i, m: 1, d: 1 }, timeZone);
    if (ts >= end) break;
    out.push(Math.max(ts, start));
    i++;
    if (i > 400) break;
  }
  return out;
}

/** Listens per day / month / year over [start, end), oldest bucket first. */
export function bucketize(
  inWindow: StoredListen[],
  start: number,
  end: number,
  timeZone: string,
  g: Granularity = granularityOf(start, end),
): Bucket[] {
  const starts = boundaries(start, end, g, timeZone);
  const buckets = starts.map((s, i) => ({ start: s, end: starts[i + 1] ?? end, count: 0 }));
  for (const l of inWindow) {
    // Binary search the bucket.
    let lo = 0;
    let hi = buckets.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (buckets[mid].start <= l.ts) lo = mid;
      else hi = mid - 1;
    }
    if (buckets[lo] && l.ts >= buckets[lo].start && l.ts < buckets[lo].end) buckets[lo].count++;
  }
  return buckets;
}

const DAY_NAMES = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"] as const;

/** Weekday × hour grid in the display time zone, in `<DailyHeatmap>`'s shape. */
export function weekHourGrid(
  inWindow: StoredListen[],
  timeZone: string,
): Record<string, Array<{ hour: number; listen_count: number }>> {
  const local = makeLocalizer(timeZone);
  const grid = DAY_NAMES.map(() => new Array<number>(24).fill(0));
  for (const l of inWindow) {
    const p = local(l.ts);
    const weekday = (new Date(Date.UTC(p.y, p.m - 1, p.d)).getUTCDay() + 6) % 7;
    grid[weekday][p.h]++;
  }
  const out: Record<string, Array<{ hour: number; listen_count: number }>> = {};
  DAY_NAMES.forEach((name, i) => {
    out[name] = grid[i].map((listen_count, hour) => ({ hour, listen_count }));
  });
  return out;
}

export interface HistoryRace {
  buckets: Bucket[];
  series: Array<{ name: string; mbid: string | null; values: number[] }>;
  leader: { name: string; mbid: string | null; gap: number } | null;
}

/** Cumulative listens of the period's top artists, bucket by bucket. */
export function historyRace(
  inWindow: StoredListen[],
  start: number,
  end: number,
  timeZone: string,
  top = 5,
): HistoryRace {
  const buckets = bucketize([], start, end, timeZone);
  const rows = new Map<string, { name: string; mbid: string | null; per: number[]; total: number }>();
  for (const l of inWindow) {
    const k = artistKey(l);
    let row = rows.get(k);
    if (!row) {
      row = { name: l.artist, mbid: null, per: new Array<number>(buckets.length).fill(0), total: 0 };
      rows.set(k, row);
    }
    if (!row.mbid && l.artistMbids.length === 1) row.mbid = l.artistMbids[0];
    let i = buckets.length - 1;
    while (i > 0 && buckets[i].start > l.ts) i--;
    if (buckets[i]) row.per[i]++;
    row.total++;
  }
  const ranked = [...rows.values()]
    .sort((a, b) => b.total - a.total || a.name.localeCompare(b.name))
    .slice(0, top);
  const series = ranked.map((r) => {
    let sum = 0;
    return { name: r.name, mbid: r.mbid, values: r.per.map((n) => (sum += n)) };
  });
  const leader = ranked[0]
    ? { name: ranked[0].name, mbid: ranked[0].mbid, gap: ranked[0].total - (ranked[1]?.total ?? 0) }
    : null;
  return { buckets, series, leader };
}

export interface Newcomer {
  name: string;
  mbid: string | null;
  count: number;
}

/** Artists first heard during the window, most played first. */
export function newcomers(
  listens: StoredListen[],
  start: number,
  end: number,
  limit = 5,
): Newcomer[] {
  const firstSeen = new Map<string, number>();
  const plays = new Map<string, Newcomer>();
  for (const l of listens) {
    const k = artistKey(l);
    const f = firstSeen.get(k);
    if (f === undefined || l.ts < f) firstSeen.set(k, l.ts);
    if (l.ts < start || l.ts >= end) continue;
    const row = plays.get(k) ?? { name: l.artist, mbid: null, count: 0 };
    if (!row.mbid && l.artistMbids.length === 1) row.mbid = l.artistMbids[0];
    row.count++;
    plays.set(k, row);
  }
  return [...plays.entries()]
    .filter(([k]) => (firstSeen.get(k) ?? 0) >= start)
    .map(([, v]) => v)
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name))
    .slice(0, limit);
}
