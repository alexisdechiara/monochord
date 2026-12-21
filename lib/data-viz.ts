/**
 * Pure maths behind the small data-viz primitives in `components/ui/`
 * (sparkline, delta badge, segmented meter, distribution bar). No React,
 * no `server-only`: usable from server and client components alike.
 */

/** Relative change from `previous` to `current` (0.12 = +12 %). `null` when there is nothing to compare. */
export function relativeDelta(current: number, previous: number | null | undefined): number | null {
  if (previous == null || !Number.isFinite(previous) || !Number.isFinite(current)) return null;
  if (previous === 0) return current === 0 ? 0 : null;
  return (current - previous) / Math.abs(previous);
}

export type DeltaDirection = "up" | "down" | "flat";

/** Direction of a change; anything within ±`flatBelow` counts as flat. */
export function deltaDirection(delta: number, flatBelow = 0.005): DeltaDirection {
  if (Math.abs(delta) < flatBelow) return "flat";
  return delta > 0 ? "up" : "down";
}

export type SparkPoint = { x: number; y: number };

/**
 * Points of a sparkline in a `width` × `height` box, with `pad` kept free at
 * the top and bottom so the stroke isn't clipped. A flat series sits in the middle.
 */
export function sparklinePoints(values: readonly number[], width: number, height: number, pad = 1): SparkPoint[] {
  const finite = values.map((v) => (Number.isFinite(v) ? v : 0));
  if (finite.length === 0) return [];
  const min = Math.min(...finite);
  const max = Math.max(...finite);
  const span = max - min;
  const usable = Math.max(0, height - pad * 2);
  const step = finite.length > 1 ? width / (finite.length - 1) : 0;
  return finite.map((v, i) => ({
    x: finite.length > 1 ? round(i * step) : round(width / 2),
    y: round(span === 0 ? height / 2 : pad + usable - ((v - min) / span) * usable),
  }));
}

/** SVG path (`M … L …`) through the points. */
export function linePath(points: readonly SparkPoint[]): string {
  return points.map((p, i) => `${i === 0 ? "M" : "L"}${p.x} ${p.y}`).join(" ");
}

/** Closed path under the line, down to `height`, for a soft area fill. */
export function areaPath(points: readonly SparkPoint[], height: number): string {
  if (points.length === 0) return "";
  const first = points[0];
  const last = points[points.length - 1];
  return `${linePath(points)} L${last.x} ${height} L${first.x} ${height} Z`;
}

/** How many of `segments` cells are lit for `value` out of `max` (rounded, clamped). */
export function litSegments(value: number, max: number, segments: number): number {
  if (!(max > 0) || !(segments > 0) || !Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(segments, Math.round((value / max) * segments)));
}

/**
 * Whole-number percentages of each value that add up to exactly 100
 * (largest remainder). All zeros → all zeros.
 */
export function shares(values: readonly number[]): number[] {
  const clean = values.map((v) => (Number.isFinite(v) && v > 0 ? v : 0));
  const total = clean.reduce((a, b) => a + b, 0);
  if (total === 0) return clean.map(() => 0);
  const raw = clean.map((v) => (v / total) * 100);
  const floors = raw.map(Math.floor);
  let left = 100 - floors.reduce((a, b) => a + b, 0);
  const order = raw
    .map((r, i) => ({ i, rest: r - Math.floor(r) }))
    .sort((a, b) => b.rest - a.rest || a.i - b.i);
  for (const { i } of order) {
    if (left <= 0) break;
    if (clean[i] === 0) continue;
    floors[i] += 1;
    left -= 1;
  }
  return floors;
}

function round(n: number): number {
  return Math.round(n * 100) / 100;
}

/**
 * Rank of each series at each step (1 = most), for a bump chart. Ties
 * keep the series' order; a series still at 0 is ranked after the others.
 * `series[i][t]` is series i's value at step t.
 */
export function bumpRanks(series: readonly (readonly number[])[]): number[][] {
  const steps = Math.max(0, ...series.map((s) => s.length));
  const out = series.map(() => new Array<number>(steps).fill(0));
  for (let t = 0; t < steps; t++) {
    const order = series
      .map((s, i) => ({ i, v: s[t] ?? 0 }))
      .sort((a, b) => b.v - a.v || a.i - b.i);
    order.forEach(({ i }, rank) => {
      out[i][t] = rank + 1;
    });
  }
  return out;
}
