import { cn } from "@/lib/utils";
import { useFormatter, useTranslations } from "next-intl";

export interface ActivityBar {
  start: number;
  count: number;
  /** Axis label, already in the visitor's language ("janv.", "12"). */
  label: string;
  /** Full label for the tooltip and screen readers ("janvier 2026"). */
  longLabel: string;
}

/**
 * Listens over the chosen period, from the cached history. The period
 * is the only thing in violet (volume colour); the period before it is
 * a grey line of the legend, never a second set of bars.
 */
export function ListeningActivityChart({
  bars,
  previous,
}: {
  bars: ActivityBar[];
  /** Listens in the previous window of the same length, when the history covers it. */
  previous?: { count: number; label: string } | null;
}) {
  const t = useTranslations("Stats");
  const format = useFormatter();
  const total = bars.reduce((sum, b) => sum + b.count, 0);
  if (total === 0) {
    return <p className="text-muted-foreground py-8 text-center text-sm">{t("noActivity")}</p>;
  }
  const max = Math.max(...bars.map((b) => b.count), 1);
  const peak = bars.reduce((a, b) => (b.count > a.count ? b : a));
  const gapClass = bars.length > 60 ? "gap-0" : bars.length > 30 ? "gap-px" : "gap-1 sm:gap-1.5";
  const delta =
    previous && previous.count > 0 ? Math.round(((total - previous.count) / previous.count) * 100) : null;
  // Axis: first, middle and last labels so a long range stays readable on a phone.
  const ticks = bars.length > 2 ? [0, Math.floor((bars.length - 1) / 2), bars.length - 1] : bars.map((_, i) => i);

  return (
    <div>
      <div className="text-muted-foreground mb-4 flex flex-wrap items-baseline gap-x-6 gap-y-1 text-xs">
        <span>
          <span className="text-foreground text-2xl font-semibold tabular-nums">{format.number(total)}</span>{" "}
          {t("listensUnit", { count: total })}
        </span>
        <span>
          {t("peak")} <span className="text-foreground tabular-nums">{format.number(peak.count)}</span> (
          {peak.longLabel})
        </span>
      </div>
      <div className="border-border/60 rounded-xl border p-4">
        <div className={cn("flex h-48 items-end", gapClass)} role="img" aria-label={t("activityAria", { count: total })}>
          {bars.map((b) => (
            <div
              key={b.start}
              className="bg-chart-1/85 hover:bg-chart-1 min-h-[1px] flex-1 rounded-t-sm transition-colors"
              style={{ height: `${(b.count / max) * 100}%` }}
              title={t("bucketTitle", { range: b.longLabel, count: b.count })}
            />
          ))}
        </div>
        <div className="text-muted-foreground mt-2 flex justify-between text-xs tabular-nums">
          {ticks.map((i) => (
            <span key={i}>{bars[i].label}</span>
          ))}
        </div>
      </div>
      <ul className="text-muted-foreground mt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs">
        <li className="flex items-center gap-1.5">
          <span className="bg-chart-1 size-2.5 rounded-sm" aria-hidden />
          {t("legendPeriod")}
        </li>
        {previous && (
          <li className="flex items-center gap-1.5">
            <span className="bg-muted-foreground/40 size-2.5 rounded-sm" aria-hidden />
            {t("legendPrevious", {
              label: previous.label,
              count: previous.count,
              delta: delta === null ? "none" : delta >= 0 ? `+${delta}` : String(delta),
            })}
          </li>
        )}
      </ul>
    </div>
  );
}
