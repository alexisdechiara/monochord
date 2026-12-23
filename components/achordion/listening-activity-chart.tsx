"use client";

import { useState } from "react";
import { useFormatter, useTranslations } from "next-intl";

import { DeltaBadge } from "@/components/ui/delta-badge";
import { relativeDelta } from "@/lib/data-viz";
import { ACTIVITY_METRICS, type ActivityMetric, type ActivityMetrics } from "@/lib/stats-metrics";
import { cn } from "@/lib/utils";

export interface ActivityBar {
  start: number;
  /** Axis label, already in the visitor's language ("janv.", "12"). */
  label: string;
  /** Full label for the tooltip and screen readers ("janvier 2026"). */
  longLabel: string;
}

/**
 * Activity over the chosen period, from the cached history, with one tab
 * per measure (listens, distinct artists, listening time). Each tab shows
 * the period's total and its change against the period before; the chart
 * draws the period in violet bars and the period before as a dashed grey
 * line, bucket for bucket.
 */
export function ListeningActivityChart({
  bars,
  metrics,
  previous,
  ongoing = false,
}: {
  bars: ActivityBar[];
  metrics: ActivityMetrics;
  /** The window before, bucketed the same way, when the history covers it. */
  previous?: { metrics: ActivityMetrics; label: string } | null;
  /** The last bar isn't over yet: drawn light with a dashed edge. */
  ongoing?: boolean;
}) {
  const t = useTranslations("Stats");
  const format = useFormatter();
  const [metric, setMetric] = useState<ActivityMetric>("listens");

  if (metrics.listens.total === 0) {
    return <p className="text-muted-foreground py-8 text-center text-sm">{t("noActivity")}</p>;
  }

  const values = metrics[metric].values;
  const prevValues = previous?.metrics[metric].values ?? null;
  const max = Math.max(1, ...values, ...(prevValues ?? []));
  const peakIndex = values.reduce((best, v, i) => (v > values[best] ? i : best), 0);
  const gapClass = bars.length > 60 ? "gap-0" : bars.length > 30 ? "gap-px" : "gap-1 sm:gap-1.5";
  // Axis: first, middle and last labels so a long range stays readable on a phone.
  const ticks = bars.length > 2 ? [0, Math.floor((bars.length - 1) / 2), bars.length - 1] : bars.map((_, i) => i);
  const fmt = (m: ActivityMetric, v: number) =>
    m === "hours" ? format.number(v, { maximumFractionDigits: v < 10 ? 1 : 0 }) : format.number(v);
  const unit = (m: ActivityMetric, v: number) => t(`metric.${m}Unit`, { count: v });

  // Previous period as a polyline across the bar centres (0-100 box).
  const line =
    prevValues && prevValues.length > 1
      ? bars
          .map((_, i) => {
            const v = prevValues[i];
            if (v === undefined) return null;
            const x = ((i + 0.5) / bars.length) * 100;
            const y = 100 - (v / max) * 100;
            return `${x.toFixed(2)},${y.toFixed(2)}`;
          })
          .filter(Boolean)
          .join(" ")
      : null;

  return (
    <div>
      <div role="tablist" aria-label={t("metric.label")} className="mb-4 grid grid-cols-3 gap-2">
        {ACTIVITY_METRICS.map((m) => {
          const total = metrics[m].total;
          const delta = previous ? relativeDelta(total, previous.metrics[m].total) : null;
          const selected = m === metric;
          return (
            <button
              key={m}
              type="button"
              role="tab"
              aria-selected={selected}
              onClick={() => setMetric(m)}
              className={cn(
                "min-w-0 rounded-lg border px-3 py-2 text-left transition-colors",
                selected ? "border-primary/40 bg-primary/5" : "border-border/60 hover:bg-muted/50",
              )}
            >
              <span className="text-muted-foreground block truncate text-xs">{t(`metric.${m}`)}</span>
              <span className="mt-0.5 block truncate text-lg font-semibold tabular-nums sm:text-xl">
                {fmt(m, total)}
                <span className="text-muted-foreground ml-1 text-xs font-medium">{unit(m, total)}</span>
              </span>
              {delta !== null && <DeltaBadge delta={delta} tone="primary" className="mt-1" />}
            </button>
          );
        })}
      </div>

      <div role="tabpanel" className="border-border/60 rounded-xl border p-4">
        <div className="text-muted-foreground mb-3 text-xs">
          {t("peak")} <span className="text-foreground tabular-nums">{fmt(metric, values[peakIndex])}</span>{" "}
          {unit(metric, values[peakIndex])} ({bars[peakIndex]?.longLabel})
        </div>
        <div className="relative h-48 sm:h-52">
          <div
            className={cn("flex h-full items-end", gapClass)}
            role="img"
            aria-label={t("metric.aria", { metric: t(`metric.${metric}`), value: fmt(metric, metrics[metric].total) })}
          >
            {bars.map((b, i) => (
              <div
                key={b.start}
                className={cn(
                  "min-h-[1px] flex-1 transition-colors",
                  ongoing && i === bars.length - 1 && values[i] > 0
                    ? "border-chart-1 bg-chart-1/15 rounded-sm border border-dashed"
                    : "bg-chart-1/85 hover:bg-chart-1 rounded-t-sm",
                )}
                style={{ height: `${(values[i] / max) * 100}%` }}
                title={`${b.longLabel} : ${fmt(metric, values[i])} ${unit(metric, values[i])}`}
              />
            ))}
          </div>
          {line && (
            <svg
              aria-hidden
              viewBox="0 0 100 100"
              preserveAspectRatio="none"
              className="pointer-events-none absolute inset-0 h-full w-full overflow-visible"
            >
              <polyline
                points={line}
                fill="none"
                stroke="var(--muted-foreground)"
                strokeOpacity={0.7}
                strokeWidth={1.5}
                strokeDasharray="4 3"
                strokeLinejoin="round"
                vectorEffect="non-scaling-stroke"
              />
            </svg>
          )}
        </div>
        {bars.length <= 12 ? (
          <div className={cn("text-muted-foreground mt-2 flex text-center text-xs tabular-nums", gapClass)}>
            {bars.map((b, i) => (
              // One label in two on phones: twelve don't fit.
              <span key={b.start} className={cn("min-w-0 flex-1 whitespace-nowrap", i % 2 === 1 && "max-sm:invisible")}>
                {b.label}
              </span>
            ))}
          </div>
        ) : (
          <div className="text-muted-foreground mt-2 flex justify-between text-xs tabular-nums">
            {ticks.map((i) => (
              <span key={i}>{bars[i].label}</span>
            ))}
          </div>
        )}
      </div>
      {previous && (
        <p className="text-muted-foreground mt-3 flex items-center gap-1.5 text-xs">
          <span className="border-muted-foreground/70 w-4 shrink-0 border-t-2 border-dashed" aria-hidden />
          {t("legendPreviousLine", {
            label: previous.label,
            value: fmt(metric, previous.metrics[metric].total),
            unit: unit(metric, previous.metrics[metric].total),
          })}
        </p>
      )}
    </div>
  );
}
