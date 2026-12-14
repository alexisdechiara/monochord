/**
 * Stats computed from the cached history for the /stats page: the
 * calendar window of a ListenBrainz stat range, the hours histogram,
 * the artists played less than in the previous period, and the
 * cumulative "race" built from ListenBrainz's artist evolution.
 * Pure, so the rules are unit-tested.
 */
import type { StoredListen } from "./listen-history-core.ts";
import type { StatRange } from "./types/stat-range.ts";

export interface StatWindow {
  start: number;
  end: number;
  prevStart: number;
  prevEnd: number;
}

interface Ymd {
  y: number;
  m: number;
  d: number;
}

/** Seconds to add to UTC to get local wall time in `timeZone` at `ts`. */
export function zoneOffset(ts: number, timeZone: string): number {
  const fmt = new Intl.DateTimeFormat("en-US", {
    timeZone,
    year: "numeric",
    month: "numeric",
    day: "numeric",
    hour: "numeric",
    minute: "numeric",
    second: "numeric",
    hourCycle: "h23",
  });
  const p: Record<string, number> = {};
  for (const part of fmt.formatToParts(new Date(ts * 1000))) {
    if (part.type !== "literal") p[part.type] = Number(part.value);
  }
  const asUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour % 24, p.minute, p.second) / 1000;
  return asUtc - ts;
}

/** Unix seconds of local midnight starting the given calendar day. */
export function localMidnight({ y, m, d }: Ymd, timeZone: string): number {
  const guess = Date.UTC(y, m - 1, d) / 1000;
  // Two passes settle the offset across a DST change.
  let ts = guess - zoneOffset(guess, timeZone);
  ts = guess - zoneOffset(ts, timeZone);
  return ts;
}

function localDate(ts: number, timeZone: string): Ymd & { weekday: number } {
  const shifted = new Date((ts + zoneOffset(ts, timeZone)) * 1000);
  return {
    y: shifted.getUTCFullYear(),
    m: shifted.getUTCMonth() + 1,
    d: shifted.getUTCDate(),
    // Monday = 0.
    weekday: (shifted.getUTCDay() + 6) % 7,
  };
}

/** Calendar day `n` days after `day` (n may be negative). */
function addDays(day: Ymd, n: number): Ymd {
  const dt = new Date(Date.UTC(day.y, day.m - 1, day.d + n));
  return { y: dt.getUTCFullYear(), m: dt.getUTCMonth() + 1, d: dt.getUTCDate() };
}

const YEAR = 365 * 86_400;

/**
 * The window a ListenBrainz range covers, in the display time zone,
 * and the window just before it (same length) for comparisons.
 * "week", "month" and "year" are the previous full week, month and
 * year; "all_time" compares the last 12 months to the 12 before.
 */
export function statWindow(range: StatRange, now: number, timeZone: string): StatWindow {
  const today = localDate(now, timeZone);
  const mid = (d: Ymd) => localMidnight(d, timeZone);
  const monday = addDays(today, -today.weekday);
  switch (range) {
    case "this_week": {
      const start = mid(monday);
      return { start, end: now, prevStart: mid(addDays(monday, -7)), prevEnd: start };
    }
    case "week": {
      const start = mid(addDays(monday, -7));
      const end = mid(monday);
      return { start, end, prevStart: mid(addDays(monday, -14)), prevEnd: start };
    }
    case "this_month": {
      const start = mid({ y: today.y, m: today.m, d: 1 });
      const prev = today.m === 1 ? { y: today.y - 1, m: 12, d: 1 } : { y: today.y, m: today.m - 1, d: 1 };
      return { start, end: now, prevStart: mid(prev), prevEnd: start };
    }
    case "month": {
      const end = mid({ y: today.y, m: today.m, d: 1 });
      const last = today.m === 1 ? { y: today.y - 1, m: 12 } : { y: today.y, m: today.m - 1 };
      const before = last.m === 1 ? { y: last.y - 1, m: 12 } : { y: last.y, m: last.m - 1 };
      const start = mid({ ...last, d: 1 });
      return { start, end, prevStart: mid({ ...before, d: 1 }), prevEnd: start };
    }
    case "this_year": {
      const start = mid({ y: today.y, m: 1, d: 1 });
      return { start, end: now, prevStart: mid({ y: today.y - 1, m: 1, d: 1 }), prevEnd: start };
    }
    case "year": {
      const start = mid({ y: today.y - 1, m: 1, d: 1 });
      const end = mid({ y: today.y, m: 1, d: 1 });
      return { start, end, prevStart: mid({ y: today.y - 2, m: 1, d: 1 }), prevEnd: start };
    }
    case "all_time":
      return { start: 0, end: now, prevStart: now - 2 * YEAR, prevEnd: now - YEAR };
  }
}

/** Newest-first history → listens with start <= ts < end. */
export function listensBetween(listens: StoredListen[], start: number, end: number): StoredListen[] {
  const out: StoredListen[] = [];
  for (const l of listens) {
    if (l.ts >= end) continue;
    if (l.ts < start) break;
    out.push(l);
  }
  return out;
}

/** Listens per local hour (0–23). */
export function hourHistogram(listens: StoredListen[], hourOf: (ts: number) => number): number[] {
  const hours = new Array<number>(24).fill(0);
  for (const l of listens) hours[hourOf(l.ts)]++;
  return hours;
}

const fold = (s: string) => s.normalize("NFKD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();

export interface FadingArtist {
  name: string;
  mbid: string | null;
  before: number;
  after: number;
}

/**
 * Artists played much less than in the previous window: at least
 * `minBefore` plays before, sorted by the plays lost.
 */
export function fadingArtists(
  listens: StoredListen[],
  w: StatWindow,
  limit = 5,
  minBefore = 5,
): FadingArtist[] {
  const tally = new Map<string, FadingArtist>();
  const bump = (l: StoredListen, key: "before" | "after") => {
    const k = fold(l.artist);
    const row = tally.get(k) ?? { name: l.artist, mbid: l.artistMbids[0] ?? null, before: 0, after: 0 };
    row[key]++;
    tally.set(k, row);
  };
  const recentStart = w.start === 0 ? w.prevEnd : w.start;
  for (const l of listens) {
    if (l.ts >= w.end) continue;
    if (l.ts >= recentStart) bump(l, "after");
    else if (l.ts >= w.prevStart && l.ts < w.prevEnd) bump(l, "before");
    else if (l.ts < w.prevStart) break;
  }
  return [...tally.values()]
    .filter((a) => a.before >= minBefore && a.after < a.before / 2)
    .sort((a, b) => b.before - b.after - (a.before - a.after) || b.before - a.before)
    .slice(0, limit);
}

export interface RaceSeries {
  name: string;
  mbid: string | null;
  /** Cumulative listens at each unit. */
  values: number[];
}

export interface Race {
  units: string[];
  series: RaceSeries[];
  leader: { name: string; mbid: string | null; gap: number } | null;
}

export interface EvolutionEntry {
  time_unit: string | number;
  artist_mbid?: string | null;
  artist_name: string;
  listen_count: number;
}

/** Cumulative listens of the top artists over the range's time units. */
export function artistRace(entries: EvolutionEntry[], top = 5): Race {
  const unitKeys: string[] = [];
  const seen = new Set<string>();
  for (const e of entries) {
    const u = String(e.time_unit);
    if (!seen.has(u)) {
      seen.add(u);
      unitKeys.push(u);
    }
  }
  if (unitKeys.every((u) => /^\d+$/.test(u))) unitKeys.sort((a, b) => Number(a) - Number(b));
  const index = new Map(unitKeys.map((u, i) => [u, i]));

  const byArtist = new Map<string, { name: string; mbid: string | null; per: number[]; total: number }>();
  for (const e of entries) {
    const k = e.artist_mbid || fold(e.artist_name);
    const row = byArtist.get(k) ?? {
      name: e.artist_name,
      mbid: e.artist_mbid ?? null,
      per: new Array<number>(unitKeys.length).fill(0),
      total: 0,
    };
    row.per[index.get(String(e.time_unit))!] += e.listen_count;
    row.total += e.listen_count;
    byArtist.set(k, row);
  }
  const ranked = [...byArtist.values()].sort((a, b) => b.total - a.total).slice(0, top);
  const series = ranked.map((r) => {
    let sum = 0;
    return { name: r.name, mbid: r.mbid, values: r.per.map((n) => (sum += n)) };
  });
  const leader =
    ranked.length > 0
      ? { name: ranked[0].name, mbid: ranked[0].mbid, gap: ranked[0].total - (ranked[1]?.total ?? 0) }
      : null;
  return { units: unitKeys, series, leader };
}
