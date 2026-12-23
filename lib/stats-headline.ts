/**
 * What /stats says first: how the period compares with the one before,
 * and four figures (time, artists, peak hour, leading artist).
 * Pure, so the rules are unit-tested.
 */
import type { StoredListen } from "./listen-history-core.ts";
import { artistKey } from "./listen-identity.ts";
import { makeLocalizer, peakHour } from "./overview-stats.ts";
import { hourHistogram, listensBetween } from "./stats-history.ts";
import type { PeriodWindow, StatsPeriod } from "./stats-period.ts";

/** Under this many listens before, a percentage says nothing. */
const MIN_COMPARED = 20;

export interface PeriodChange {
  direction: "more" | "less" | "same";
  /** Whole percentage, never negative. */
  pct: number;
}

/**
 * The period's listens against the one before. A period still running is
 * compared with the same stretch of the one before ("in 2025 by the same
 * date"), not with all of it. Null when there is nothing to compare.
 */
export function periodChange(
  history: StoredListen[],
  period: StatsPeriod,
  win: PeriodWindow,
  count: number,
): PeriodChange | null {
  if (period === "all_time" || !win.hasPrevious) return null;
  const end = Math.min(win.prevEnd, win.prevStart + (win.end - win.start));
  const before = listensBetween(history, win.prevStart, end).length;
  if (before < MIN_COMPARED) return null;
  const pct = Math.round((Math.abs(count - before) / before) * 100);
  return { direction: pct === 0 ? "same" : count > before ? "more" : "less", pct };
}

export interface PeriodPeak {
  hour: number;
  /** Busiest weekday at that hour, Monday = 0. */
  weekday: number;
}

export function periodPeak(inWindow: StoredListen[], timeZone: string): PeriodPeak | null {
  const local = makeLocalizer(timeZone);
  const hour = peakHour(hourHistogram(inWindow, (ts) => local(ts).h));
  if (hour === null) return null;
  const days = new Array<number>(7).fill(0);
  for (const l of inWindow) {
    const p = local(l.ts);
    if (p.h === hour) days[(new Date(Date.UTC(p.y, p.m - 1, p.d)).getUTCDay() + 6) % 7]++;
  }
  return { hour, weekday: days.indexOf(Math.max(...days)) };
}

export interface PeriodLeader {
  name: string;
  mbid: string | null;
  count: number;
  /** When the artist took the lead for good (unix seconds). */
  since: number;
}

/** The period's most played artist, and since when nobody caught up. */
export function periodLeader(inWindow: StoredListen[]): PeriodLeader | null {
  const counts = new Map<string, number>();
  let leader: { key: string; since: number } | null = null;
  // Newest first in the cache: walk it from the oldest.
  for (let i = inWindow.length - 1; i >= 0; i--) {
    const key = artistKey(inWindow[i]);
    const n = (counts.get(key) ?? 0) + 1;
    counts.set(key, n);
    if (!leader || (leader.key !== key && n > counts.get(leader.key)!)) {
      leader = { key, since: inWindow[i].ts };
    }
  }
  if (!leader) return null;
  const { key, since } = leader;
  const mine = inWindow.filter((l) => artistKey(l) === key);
  return {
    name: mine[0].artist,
    mbid: mine.find((l) => l.artistMbids.length === 1)?.artistMbids[0] ?? null,
    count: mine.length,
    since,
  };
}
