import type { ReactNode } from "react";
import { Info } from "lucide-react";
import { useFormatter, useTranslations } from "next-intl";
import type { OverviewStats } from "@/lib/overview-stats";
import { IconTooltip } from "@/components/ui/icon-tooltip";
import { cn } from "@/lib/utils";

function Kpi({
  label,
  value,
  hint,
  info,
  main = false,
}: {
  label: string;
  value: ReactNode;
  hint?: ReactNode;
  /** Explanation behind an (i) button: tooltip on hover/focus, label for screen readers. */
  info?: string;
  main?: boolean;
}) {
  return (
    <div
      className={cn(
        "border-border/60 bg-card min-w-0 rounded-xl border p-4",
        main && "border-chart-1/40 bg-chart-1/5 col-span-2 lg:col-span-1",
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
      <p
        className={cn(
          "mt-1 truncate font-semibold tracking-tight tabular-nums",
          main ? "text-3xl sm:text-4xl" : "text-2xl",
        )}
      >
        {value}
      </p>
      {hint && <p className="text-muted-foreground mt-1 truncate text-xs">{hint}</p>}
    </div>
  );
}

/**
 * Headline numbers from the history: this week first (the number that
 * moves), then three secondary numbers over the last 12 months.
 */
export function KpiRow({ stats, currentMonth }: { stats: OverviewStats; currentMonth: { year: number; month: number } }) {
  const t = useTranslations("Overview");
  const format = useFormatter();
  const monthName = (year: number, month: number) =>
    format.dateTime(new Date(Date.UTC(year, month - 1, 15)), { month: "long", timeZone: "UTC" });
  const pct = (n: number) => format.number(n, { style: "percent", maximumFractionDigits: 0 });
  const { count, previous } = stats.week;
  const change = previous > 0 ? (count - previous) / previous : null;

  return (
    <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-[minmax(0,1.4fr)_repeat(3,minmax(0,1fr))]">
      <Kpi
        main
        label={t("kpiWeek")}
        value={t("kpiWeekValue", { count })}
        hint={
          change !== null ? (
            <span className={change >= 0 ? "text-foreground" : undefined}>
              {t("kpiWeekChange", {
                change: format.number(change, { style: "percent", maximumFractionDigits: 0, signDisplay: "exceptZero" }),
              })}
            </span>
          ) : (
            t("kpiWeekNoPrevious")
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
