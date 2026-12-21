import { useFormatter } from "next-intl";

import { cn } from "@/lib/utils";

/**
 * A big number, shortened past `compactFrom` ("11 k", "1,2 M") with the
 * exact value kept for screen readers and as a tooltip. Tabular digits so a
 * row of figures lines up.
 */
export function MetricValue({
  value,
  compactFrom = 10_000,
  unit,
  className,
}: {
  value: number;
  compactFrom?: number;
  /** Already-translated unit shown after the number, smaller ("h", "listens"). */
  unit?: string;
  className?: string;
}) {
  const format = useFormatter();
  const exact = format.number(value);
  const compact = Math.abs(value) >= compactFrom;
  const shown = compact
    ? format.number(value, { notation: "compact", maximumFractionDigits: 1 })
    : exact;

  return (
    <span
      data-slot="metric-value"
      className={cn("font-semibold whitespace-nowrap tabular-nums", className)}
      title={compact ? exact : undefined}
    >
      {compact ? (
        <>
          <span aria-hidden>{shown}</span>
          <span className="sr-only">{exact}</span>
        </>
      ) : (
        shown
      )}
      {unit ? <span className="text-muted-foreground ml-1 text-[0.6em] font-medium">{unit}</span> : null}
    </span>
  );
}
