import { areaPath, linePath, sparklinePoints } from "@/lib/data-viz";
import { cn } from "@/lib/utils";

/**
 * A tiny trend line drawn as plain SVG (no chart library, no client JS).
 * Decorative: the figure next to it carries the meaning, so it is hidden from
 * screen readers unless `label` is given. `provisional` draws the last
 * segment dashed, for a period that isn't over yet (this week, this month).
 * Colour follows `currentColor`, so set it with a `text-*` class.
 */
export function Sparkline({
  values,
  width = 96,
  height = 28,
  area = true,
  provisional = false,
  label,
  className,
}: {
  values: readonly number[];
  width?: number;
  height?: number;
  area?: boolean;
  provisional?: boolean;
  label?: string;
  className?: string;
}) {
  const pts = sparklinePoints(values, width, height, 2);
  if (pts.length < 2) return null;

  const solid = provisional ? pts.slice(0, -1) : pts;
  const tail = provisional ? pts.slice(-2) : [];
  const last = pts[pts.length - 1];

  return (
    <svg
      data-slot="sparkline"
      viewBox={`0 0 ${width} ${height}`}
      width={width}
      height={height}
      role={label ? "img" : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
      className={cn("text-primary overflow-visible", className)}
    >
      {area ? <path d={areaPath(pts, height)} fill="currentColor" opacity={0.12} /> : null}
      {solid.length > 1 ? (
        <path
          d={linePath(solid)}
          fill="none"
          stroke="currentColor"
          strokeWidth={1.5}
          strokeLinecap="round"
          strokeLinejoin="round"
          vectorEffect="non-scaling-stroke"
        />
      ) : null}
      {tail.length === 2 ? (
        <path
          d={linePath(tail)}
          fill="none"
          stroke="currentColor"
          strokeWidth={1.5}
          strokeDasharray="3 3"
          strokeLinecap="round"
          vectorEffect="non-scaling-stroke"
        />
      ) : null}
      <circle cx={last.x} cy={last.y} r={2} fill="currentColor" />
    </svg>
  );
}
