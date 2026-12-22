import type { ReactNode } from "react";
import { Info } from "lucide-react";
import { useFormatter, useTranslations } from "next-intl";
import type { OverviewStats } from "@/lib/overview-stats";
import { IconTooltip } from "@/components/ui/icon-tooltip";
import { cn } from "@/lib/utils";
import { relativeDelta } from "@/lib/data-viz";
import { DeltaBadge } from "@/components/ui/delta-badge";
import { MetricValue } from "@/components/ui/metric-value";
import { Sparkline } from "@/components/ui/sparkline";

function Kpi({
  label,
  value,
  hint,
  info,
  aside,
  main = false,
}: {
  label: string;
  value: ReactNode;
  hint?: ReactNode;
  /** Small picture beside the value (sparkline). */
  aside?: ReactNode;
  /** Explanation behind an (i) button: tooltip on hover/focus, label for screen readers. */
  info?: string;
  main?: boolean;
}) {
  return (
    <div
      className={cn(
        "border-border/60 bg-card min-w-0 rounded-xl border p-4",
        main && "border-chart-1/40 bg-chart-1/5",
      )}
    >
      <p className="text-muted-foreground flex items-center gap-1 text-xs font-medium">
        <span className="truncate">{label}</span>
        {info && (
          <IconTooltip label={info} side="bottom" align="end">
            <button
              type="button"
              aria-label={info}
              className="hover:text-foreground relative grid size-4 place-items-center rounded-full pointer-coarse:before:absolute pointer-coarse:before:-inset-3"
            >
              <Info className="size-3.5" aria-hidden />
            </button>
          </IconTooltip>
        )}
      </p>
      <div className="mt-1 flex min-w-0 items-end justify-between gap-3">
        <p
          className={cn(
            "min-w-0 truncate font-semibold tracking-tight tabular-nums",
            main ? "text-2xl sm:text-4xl" : "text-2xl",
          )}
        >
          {value}
        </p>
        {aside && <div className="mb-1 hidden shrink-0 sm:block">{aside}</div>}
      </div>
      {hint && <div className="text-muted-foreground mt-1 flex min-w-0 items-center gap-1.5 text-xs">{hint}</div>}
    </div>
  );
}

/**
 * Headline numbers from the history: this week first (the number that
 * moves), then three secondary numbers over the last 12 months. Two by two on
 * phones and tablets, so none is left alone on its line.
 */
export function KpiRow({ stats, currentMonth }: { stats: OverviewStats; currentMonth: { year: number; month: number } }) {
  const t = useTranslations("Overview");
  const format = useFormatter();
  const monthName = (year: number, month: number) =>
    format.dateTime(new Date(Date.UTC(year, month - 1, 15)), { month: "long", timeZone: "UTC" });
  const pct = (n: number) => format.number(n, { style: "percent", maximumFractionDigits: 0 });
  const { count, previous, days } = stats.week;
  const change = previous > 0 ? relativeDelta(count, previous) : null;

  return (
    <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-[minmax(0,1.4fr)_repeat(3,minmax(0,1fr))]">
      <Kpi
        main
        label={t("kpiWeek")}
        value={
          <>
            <MetricValue value={count} />
            <span className="text-muted-foreground ml-1.5 text-sm font-medium">{t("kpiWeekUnit", { count })}</span>
          </>
        }
        aside={<Sparkline values={days} provisional width={88} height={32} label={t("kpiWeekSpark")} />}
        hint={
          change !== null ? (
            <>
              <DeltaBadge delta={change} tone="primary" />
              <span className="min-w-0 sm:truncate">{t("kpiWeekChangeLabel")}</span>
            </>
          ) : (
            <span className="min-w-0 sm:truncate">{t("kpiWeekNoPrevious")}</span>
          )
        }
        info={t("kpiWeekInfo")}
      />
      <Kpi
        label={t("kpiListens")}
        value={format.number(stats.listenCount)}
        hint={t("kpiPerDay", { count: Math.round(stats.perDay) })}
      />
      <Kpi
        label={t("kpiArtistsMonth", { month: monthName(currentMonth.year, currentMonth.month) })}
        value={format.number(stats.distinctArtistsThisMonth)}
        hint={t("kpiArtistsOf", { total: stats.distinctArtists })}
      />
      <Kpi
        label={t("kpiTop10")}
        value={stats.listenCount > 0 ? pct(stats.top10Share) : t("kpiNone")}
        hint={stats.listenCount > 0 ? t("kpiTop10Hint") : undefined}
        info={t("kpiTop10Info")}
      />
    </div>
  );
}
