/**
 * Streaks and all-time records from the owner's whole history: days in
 * a row with music, the busiest day, the most hours in a day, an artist
 * or a track played on a loop, the busiest month. Pure and client-safe;
 * "now" and the display time zone are passed in, days are local days.
 */
import type { StoredListen } from "./listen-history-core.ts";
import { artistKey, foldName } from "./listen-identity.ts";
import { dayKey, makeLocalizer } from "./overview-stats.ts";

/** Used for a listen without a duration (a typical track length). */
export const ESTIMATED_TRACK_MS = 210_000;
/** Two listens further apart than this don't make one loop. */
export const LOOP_GAP_S = 30 * 60;

export interface Streak {
  days: number;
  /** "YYYY-MM-DD", local. */
  from: string;
  to: string;
}

export interface Loop {
  count: number;
  artist: string;
  artistMbid: string | null;
  /** Only on a track loop. */
  track?: string;
  recordingMbid?: string | null;
  /** Local day the loop started on. */
  date: string;
}

export interface ListeningRecords {
  /**
   * Days in a row up to today. A streak that ended yesterday is still
   * alive (today can still count); `today` says whether today has music.
   */
  current: Streak & { today: boolean };
  longest: Streak | null;
  biggestDay: { date: string; count: number } | null;
  /** Most listening time in one local day, in ms. */
  longestDay: { date: string; ms: number; estimated: boolean } | null;
  biggestMonth: { year: number; month: number; count: number } | null;
  artistLoop: Loop | null;
  trackLoop: Loop | null;
  activeDays: number;
}

const DAY_MS = 86_400_000;
const dayNumber = (key: string) => Date.parse(`${key}T00:00:00Z`) / DAY_MS;
const keyOfDayNumber = (n: number) => new Date(n * DAY_MS).toISOString().slice(0, 10);

const trackKey = (l: StoredListen) =>
  l.recordingMbid ?? `${artistKey(l)}|${foldName(l.track)}`;

export function listeningRecords(
  listens: readonly StoredListen[],
  nowTs: number,
  timeZone: string,
): ListeningRecords {
  const local = makeLocalizer(timeZone);
  const dayCounts = new Map<string, number>();
  const dayMs = new Map<string, { ms: number; estimated: boolean }>();
  const monthCounts = new Map<string, number>();

  let artistLoop: Loop | null = null;
  let trackLoop: Loop | null = null;
  // Running loops, walked oldest first.
  let aRun: { key: string; count: number; first: StoredListen; lastTs: number } | null = null;
  let tRun: { key: string; count: number; first: StoredListen; lastTs: number } | null = null;

  const toLoop = (run: { count: number; first: StoredListen }, withTrack: boolean): Loop => {
    const p = local(run.first.ts);
    return {
      count: run.count,
      artist: run.first.artist,
      artistMbid: run.first.artistMbids[0] ?? null,
      ...(withTrack ? { track: run.first.track, recordingMbid: run.first.recordingMbid } : {}),
      date: dayKey(p.y, p.m, p.d),
    };
  };

  // The history is newest first; loops read oldest first.
  for (let i = listens.length - 1; i >= 0; i--) {
    const l = listens[i];
    if (l.ts > nowTs) continue;
    const p = local(l.ts);
    const day = dayKey(p.y, p.m, p.d);
    dayCounts.set(day, (dayCounts.get(day) ?? 0) + 1);
    const ms = dayMs.get(day) ?? { ms: 0, estimated: false };
    if (l.durationMs && l.durationMs > 0) ms.ms += Math.min(l.durationMs, 3 * 3_600_000);
    else {
      ms.ms += ESTIMATED_TRACK_MS;
      ms.estimated = true;
    }
    dayMs.set(day, ms);
    const month = `${p.y}-${p.m}`;
    monthCounts.set(month, (monthCounts.get(month) ?? 0) + 1);

    const a = artistKey(l);
    if (aRun && aRun.key === a && l.ts - aRun.lastTs <= LOOP_GAP_S) {
      aRun.count++;
      aRun.lastTs = l.ts;
    } else aRun = { key: a, count: 1, first: l, lastTs: l.ts };
    if (aRun.count > 1 && (!artistLoop || aRun.count > artistLoop.count)) artistLoop = toLoop(aRun, false);

    const tk = trackKey(l);
    if (tRun && tRun.key === tk && l.ts - tRun.lastTs <= LOOP_GAP_S) {
      tRun.count++;
      tRun.lastTs = l.ts;
    } else tRun = { key: tk, count: 1, first: l, lastTs: l.ts };
    if (tRun.count > 1 && (!trackLoop || tRun.count > trackLoop.count)) trackLoop = toLoop(tRun, true);
  }

  let biggestDay: ListeningRecords["biggestDay"] = null;
  for (const [date, count] of dayCounts) {
    if (!biggestDay || count > biggestDay.count || (count === biggestDay.count && date > biggestDay.date)) {
      biggestDay = { date, count };
    }
  }
  let longestDay: ListeningRecords["longestDay"] = null;
  for (const [date, v] of dayMs) {
    if (!longestDay || v.ms > longestDay.ms) longestDay = { date, ms: v.ms, estimated: v.estimated };
  }
  let biggestMonth: ListeningRecords["biggestMonth"] = null;
  // Ties go to the most recent day / month: the record you remember.
  for (const [k, count] of monthCounts) {
    const [y, m] = k.split("-").map(Number);
    if (
      !biggestMonth ||
      count > biggestMonth.count ||
      (count === biggestMonth.count && y * 12 + m > biggestMonth.year * 12 + biggestMonth.month)
    ) {
      biggestMonth = { year: y, month: m, count };
    }
  }

  // Streaks over the sorted active days.
  const days = [...dayCounts.keys()].map(dayNumber).sort((x, y) => x - y);
  let longest: Streak | null = null;
  let runStart = 0;
  for (let i = 0; i < days.length; i++) {
    if (i > 0 && days[i] !== days[i - 1] + 1) runStart = i;
    const len = i - runStart + 1;
    if (!longest || len > longest.days) {
      longest = { days: len, from: keyOfDayNumber(days[runStart]), to: keyOfDayNumber(days[i]) };
    }
  }
  const n = local(nowTs);
  const todayKey = dayKey(n.y, n.m, n.d);
  const today = dayNumber(todayKey);
  const active = new Set(days);
  const hasToday = active.has(today);
  let end = hasToday ? today : today - 1;
  let start = end;
  while (active.has(start)) start--;
  const currentDays = end - start;
  if (currentDays === 0) end = today;
  const current = {
    days: currentDays,
    from: keyOfDayNumber(currentDays > 0 ? start + 1 : today),
    to: keyOfDayNumber(end),
    today: hasToday,
  };

  return {
    current,
    longest,
    biggestDay,
    longestDay,
    biggestMonth,
    artistLoop,
    trackLoop,
    activeDays: days.length,
  };
}

/**
 * Just the current streak's length, by the same rule as
 * `listeningRecords().current` (a streak that ended yesterday is still
 * alive), without walking the whole history: `listens` is newest first,
 * so the walk stops at the first gap. Used by the profile header's chip,
 * so it always agrees with the Records card.
 */
export function currentStreakDays(listens: readonly StoredListen[], nowTs: number, timeZone: string): number {
  const local = makeLocalizer(timeZone);
  const n = local(nowTs);
  const today = dayNumber(dayKey(n.y, n.m, n.d));
  const active = new Set<number>();
  let lowest = Infinity;
  for (const l of listens) {
    if (l.ts > nowTs) continue;
    const p = local(l.ts);
    const d = dayNumber(dayKey(p.y, p.m, p.d));
    if (lowest !== Infinity && d < lowest - 1) break;
    active.add(d);
    if (d < lowest) lowest = d;
  }
  let day = active.has(today) ? today : today - 1;
  let days = 0;
  while (active.has(day)) {
    days++;
    day--;
  }
  return days;
}
