import { makeLocalizer, monthIndex } from "./overview-stats.ts";

export interface MonthSlot {
  year: number;
  month: number; // 1-12
  count: number;
}

/** Listens per local month: the current month and the 11 before, oldest first. */
export function lastTwelveMonths(timestamps: readonly number[], now: number, timeZone: string): MonthSlot[] {
  const local = makeLocalizer(timeZone);
  const n = local(now);
  const first = monthIndex(n.y, n.m) - 11;
  const months = Array.from({ length: 12 }, (_, i) => {
    const mi = first + i;
    return { year: Math.floor(mi / 12), month: (mi % 12) + 1, count: 0 };
  });
  for (const ts of timestamps) {
    const p = local(ts);
    const slot = monthIndex(p.y, p.m) - first;
    if (slot >= 0 && slot < 12) months[slot].count++;
  }
  return months;
}
