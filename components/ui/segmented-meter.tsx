import { useTranslations } from "next-intl";

import { litSegments } from "@/lib/data-viz";
import { cn } from "@/lib/utils";

/**
 * A row of cells lit up to `value` out of `max`: a streak against its record,
 * days listened this week. `role="meter"` with the real numbers, so it reads
 * right without the picture.
 */
export function SegmentedMeter({
  value,
  max,
  segments = Math.min(Math.max(1, Math.round(max)), 30),
  label,
  className,
}: {
  value: number;
  max: number;
  segments?: number;
  /** What is measured, already translated ("Current streak"). */
  label: string;
  className?: string;
}) {
  const t = useTranslations("DataViz");
  const lit = litSegments(value, max, segments);
  return (
    <div
      data-slot="segmented-meter"
      role="meter"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={max}
      aria-valuenow={Math.min(value, max)}
      aria-valuetext={t("meter", { value, max })}
      className={cn("flex h-2 w-full gap-0.5", className)}
    >
      {Array.from({ length: segments }, (_, i) => (
        <span
          key={i}
          className={cn("min-w-0 flex-1 rounded-[2px]", i < lit ? "bg-primary" : "bg-muted")}
        />
      ))}
    </div>
  );
}
