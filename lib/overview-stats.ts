/**
 * Numbers for the overview page, computed from the cached history
 * (`lib/listen-history.ts`). Pure and client-safe: no I/O, the time
 * zone and "now" are passed in.
 *
 * "12 months" means the current calendar month and the 11 before it,
 * so the current (partial) month is included and flagged.
 */
import type { StoredListen } from "./listen-history-core.ts";
import { topsOf, type AlbumTop, type ArtistTop } from "./listen-aggregate.ts";
import { artistKey } from "./listen-identity.ts";
import { ESTIMATED_TRACK_MS } from "./listening-records.ts";

export interface LocalParts {
  y: number;
  m: number; // 1-12
  d: number;
  h: number; // 0-23
}

/**
 * Converts unix seconds to calendar parts in `timeZone`. Offsets are
 * whole quarter hours, so results are memoized per 15-minute slot:
 * a full history costs a few thousand Intl calls, not one per listen.
 * One localizer per time zone is kept, so those calls are paid once per
 * process and not again on every page view.
 */
export function makeLocalizer(timeZone: string): (ts: number) => LocalParts {
  let localizer = localizers.get(timeZone);
  if (!localizer) localizers.set(timeZone, (localizer = createLocalizer(timeZone)));
  return localizer;
}

const localizers = new Map<string, (ts: number) => LocalParts>();
/** About five years of quarter hours; past that the memo starts over. */
const MAX_SLOTS = 200_000;

function createLocalizer(timeZone: string): (ts: number) => LocalParts {
  const fmt = new Intl.DateTimeFormat("en-US", {
    timeZone,
    year: "numeric",
    month: "numeric",
    day: "numeric",
    hour: "numeric",
    hourCycle: "h23",
  });
  const cache = new Map<number, LocalParts>();
  return (ts) => {
    const slot = Math.floor(ts / 900);
    let parts = cache.get(slot);
    if (!parts) {
      const p: Record<string, number> = {};
      for (const part of fmt.formatToParts(new Date(slot * 900 * 1000))) {
        if (part.type !== "literal") p[part.type] = Number(part.value);
      }
      parts = { y: p.year, m: p.month, d: p.day, h: p.hour % 24 };
      if (cache.size >= MAX_SLOTS) cache.clear();
      cache.set(slot, parts);
    }
    return parts;
  };
}

/** Months since year 0, so consecutive months differ by 1. */
export const monthIndex = (y: number, m: number) => y * 12 + (m - 1);

/** "YYYY-MM-DD" for a calendar date. */
export const dayKey = (y: number, m: number, d: number) =>
  `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;

export interface MonthCount {
  year: number;
  month: number; // 1-12
  count: number;
  current: boolean;
}

export interface CalendarDay {
  /** "YYYY-MM-DD" */
  date: string;
  count: number;
  /** 0 = Monday … 6 = Sunday */
  weekday: number;
}

export interface OverviewStats {
  /** Listens in the 12-month window. */
  listenCount: number;
  /** Listening time in the window, in ms (`ESTIMATED_TRACK_MS` for a listen without a duration). */
  listeningMs: number;
  /**
   * The last 7 days (rolling, up to now) against the 7 days before, so the
   * figure never drops to zero on a Monday. `days` holds one count per
   * local day, oldest first, today (unfinished) last.
   */
  week: { count: number; previous: number; days: number[] };
  /** Average listens per day over the days the window covers. */
  perDay: number;
  distinctArtists: number;
  distinctArtistsThisMonth: number;
  /** Share (0-1) of window listens going to the 10 most played artists. */
  top10Share: number;
  /** Artists outside the top 10. */
  otherArtists: number;
  /** Busiest month of the window, with its change against the month before. */
  recordMonth: { year: number; month: number; count: number; changeVsPrevious: number | null } | null;
  months: MonthCount[];
  /** Listens per local hour (0-23) over the window. */
  hours: number[];
  topArtists: ArtistTop[];
  topAlbums: AlbumTop[];
  calendar: {
    /** Rolling year ending today, oldest first, starting on a Monday. */
    days: CalendarDay[];
    activeDays: number;
    longestStreak: number;
    biggestDay: { date: string; count: number } | null;
  };
}


export function overviewStats(
  listens: StoredListen[],
  nowTs: number,
  timeZone: string,
  limit = 10,
): OverviewStats {
  const local = makeLocalizer(timeZone);
  const now = local(nowTs);
  const currentMonth = monthIndex(now.y, now.m);
  const firstMonth = currentMonth - 11;

  // Calendar: 365 days back from today, then back to the Monday.
  const today = Date.UTC(now.y, now.m - 1, now.d);
  const DAY = 86_400_000;
  let start = today - 364 * DAY;
  start -= ((new Date(start).getUTCDay() + 6) % 7) * DAY;
  const startDate = new Date(start);
  const calStartKey = dayKey(
    startDate.getUTCFullYear(),
    startDate.getUTCMonth() + 1,
    startDate.getUTCDate(),
  );

  const monthCounts = new Map<number, number>();
  const dayCounts = new Map<string, number>();
  const hours = new Array<number>(24).fill(0);
  const artistCounts = new Map<string, number>();
  const artistsThisMonth = new Set<string>();
  const inWindow: StoredListen[] = [];

  // Newest first: stop once both windows are behind us.
  for (const l of listens) {
    const p = local(l.ts);
    const mi = monthIndex(p.y, p.m);
    const key = dayKey(p.y, p.m, p.d);
    const inCalendar = key >= calStartKey;
    if (mi < firstMonth && !inCalendar) break;
    if (inCalendar) dayCounts.set(key, (dayCounts.get(key) ?? 0) + 1);
    if (mi < firstMonth || mi > currentMonth) continue;
    inWindow.push(l);
    monthCounts.set(mi, (monthCounts.get(mi) ?? 0) + 1);
    hours[p.h]++;
    const a = artistKey(l);
    artistCounts.set(a, (artistCounts.get(a) ?? 0) + 1);
    if (mi === currentMonth) artistsThisMonth.add(a);
  }

  const months: MonthCount[] = [];
  for (let mi = firstMonth; mi <= currentMonth; mi++) {
    months.push({
      year: Math.floor(mi / 12),
      month: (mi % 12) + 1,
      count: monthCounts.get(mi) ?? 0,
      current: mi === currentMonth,
    });
  }

  let recordMonth: OverviewStats["recordMonth"] = null;
  months.forEach((m, i) => {
    if (m.count > 0 && (!recordMonth || m.count > recordMonth.count)) {
      const prev = i > 0 ? months[i - 1].count : 0;
      recordMonth = {
        year: m.year,
        month: m.month,
        count: m.count,
        changeVsPrevious: prev > 0 ? (m.count - prev) / prev : null,
      };
    }
  });

  const listenCount = inWindow.length;
  const sortedArtists = [...artistCounts.values()].sort((a, b) => b - a);
  const top10 = sortedArtists.slice(0, 10).reduce((s, n) => s + n, 0);
  // Days covered: from the 1st of the first month to today.
  const windowDays =
    Math.round((today - Date.UTC(Math.floor(firstMonth / 12), firstMonth % 12, 1)) / DAY) + 1;

  const days: CalendarDay[] = [];
  let activeDays = 0;
  let longestStreak = 0;
  let streak = 0;
  let biggestDay: { date: string; count: number } | null = null;
  for (let t = start, i = 0; t <= today; t += DAY, i++) {
    const d = new Date(t);
    const date = dayKey(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate());
    const count = dayCounts.get(date) ?? 0;
    days.push({ date, count, weekday: i % 7 });
    if (count > 0) {
      activeDays++;
      streak++;
      longestStreak = Math.max(longestStreak, streak);
      if (!biggestDay || count > biggestDay.count) biggestDay = { date, count };
    } else {
      streak = 0;
    }
  }

  // The last 7 days (rolling, so a Monday isn't empty) against the 7
  // before, plus one count per local day for the sparkline (today last).
  const week = { count: 0, previous: 0, days: new Array<number>(7).fill(0) };
  const firstDayKeys: string[] = [];
  for (let i = 6; i >= 0; i--) {
    const d = new Date(today - i * DAY);
    firstDayKeys.push(dayKey(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate()));
  }
  for (const l of listens) {
    if (l.ts > nowTs) continue;
    const age = nowTs - l.ts;
    if (age < 7 * 86_400) {
      week.count++;
      const p = local(l.ts);
      const at = firstDayKeys.indexOf(dayKey(p.y, p.m, p.d));
      if (at >= 0) week.days[at]++;
    } else if (age < 14 * 86_400) week.previous++;
    else break;
  }

  const tops = topsOf(inWindow, limit);
  return {
    listenCount,
    listeningMs: inWindow.reduce((ms, l) => ms + (l.durationMs && l.durationMs > 0 ? l.durationMs : ESTIMATED_TRACK_MS), 0),
    week,
    perDay: listenCount / windowDays,
    distinctArtists: artistCounts.size,
    distinctArtistsThisMonth: artistsThisMonth.size,
    top10Share: listenCount > 0 ? top10 / listenCount : 0,
    otherArtists: Math.max(0, artistCounts.size - 10),
    recordMonth,
    months,
    hours,
    topArtists: tops.artists,
    topAlbums: tops.albums,
    calendar: { days, activeDays, longestStreak, biggestDay },
  };
}

/** Peak hour (0-23), or null with no listens. */
export function peakHour(hours: number[]): number | null {
  let best = -1;
  let at: number | null = null;
  hours.forEach((n, h) => {
    if (n > best && n > 0) {
      best = n;
      at = h;
    }
  });
  return at;
}

/** Intensity level 0-4 for a calendar cell, by fixed thresholds of the busiest day. */
export function calendarLevel(count: number, max: number): 0 | 1 | 2 | 3 | 4 {
  if (count <= 0 || max <= 0) return 0;
  const r = count / max;
  if (r <= 0.25) return 1;
  if (r <= 0.5) return 2;
  if (r <= 0.75) return 3;
  return 4;
}

/** Listen-count range of each non-empty calendar level, for the legend. */
export function calendarLevelRanges(max: number): Array<{ level: 1 | 2 | 3 | 4; from: number; to: number }> {
  const out: Array<{ level: 1 | 2 | 3 | 4; from: number; to: number }> = [];
  let from = 1;
  for (const level of [1, 2, 3, 4] as const) {
    const to = level === 4 ? max : Math.floor((level / 4) * max);
    if (to >= from) {
      out.push({ level, from, to });
      from = to + 1;
    }
  }
  return out;
}
