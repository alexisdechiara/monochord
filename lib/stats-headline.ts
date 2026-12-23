/**
 * What /stats says first: how the period compares with the one before.
 * Pure, so the rules are unit-tested.
 */
import type { StoredListen } from "./listen-history-core.ts";
import { listensBetween } from "./stats-history.ts";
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
