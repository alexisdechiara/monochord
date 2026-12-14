export const STAT_RANGES = [
  "this_week",
  "week",
  "this_month",
  "month",
  "this_year",
  "year",
  "all_time",
] as const;

export type StatRange = (typeof STAT_RANGES)[number];
