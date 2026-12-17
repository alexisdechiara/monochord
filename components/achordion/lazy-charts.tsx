"use client";

import dynamic from "next/dynamic";

/**
 * Recharts (with its Redux store) is the heaviest library in the app.
 * Loading the two charts through `next/dynamic` keeps it in its own
 * chunk, fetched only by the pages that draw a chart. They still render
 * on the server, so the first paint is unchanged; the placeholders only
 * show during a client-side navigation, at the chart's own height.
 */
export const MonthlyListensChart = dynamic(
  () => import("./overview/monthly-listens-chart").then((m) => m.MonthlyListensChart),
  { loading: () => <div className="h-60 w-full" aria-hidden /> },
);

export const RaceChart = dynamic(
  () => import("./stats/race-chart").then((m) => m.RaceChart),
  { loading: () => <div className="h-64 w-full" aria-hidden /> },
);
