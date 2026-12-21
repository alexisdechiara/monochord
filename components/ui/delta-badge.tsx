import { ArrowDownRight, ArrowUpRight, Minus } from "lucide-react";
import { useFormatter, useTranslations } from "next-intl";

import { deltaDirection } from "@/lib/data-viz";
import { cn } from "@/lib/utils";

/**
 * Change against a previous period, as a small pill: "↗ +12 %".
 * Deliberately neutral (no green / red): listening more or less is not
 * good or bad. `tone="primary"` tints a rise with the theme's primary.
 * `delta` is a ratio (0.12 = +12 %); `null` renders nothing.
 */
export function DeltaBadge({
  delta,
  tone = "neutral",
  className,
}: {
  delta: number | null;
  tone?: "neutral" | "primary";
  className?: string;
}) {
  const format = useFormatter();
  const t = useTranslations("DataViz.delta");
  if (delta == null || !Number.isFinite(delta)) return null;

  const direction = deltaDirection(delta);
  const value = format.number(Math.abs(delta), { style: "percent", maximumFractionDigits: Math.abs(delta) < 0.1 ? 1 : 0 });
  const Icon = direction === "up" ? ArrowUpRight : direction === "down" ? ArrowDownRight : Minus;
  const sign = direction === "up" ? "+" : direction === "down" ? "−" : "";

  return (
    <span
      data-slot="delta-badge"
      data-direction={direction}
      aria-label={t(direction, { value })}
      className={cn(
        "inline-flex items-center gap-0.5 rounded-full px-1.5 py-0.5 text-xs font-medium whitespace-nowrap tabular-nums",
        tone === "primary" && direction === "up"
          ? "bg-primary/10 text-primary"
          : "bg-muted text-muted-foreground",
        className,
      )}
    >
      <Icon aria-hidden className="size-3.5 shrink-0" />
      <span aria-hidden>
        {sign}
        {value}
      </span>
    </span>
  );
}
