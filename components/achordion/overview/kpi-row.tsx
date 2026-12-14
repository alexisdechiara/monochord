import { useFormatter, useTranslations } from "next-intl";
import type { OverviewStats } from "@/lib/overview-stats";

function Kpi({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="border-border/60 bg-card min-w-0 rounded-xl border p-4">
      <p className="text-muted-foreground text-xs font-medium">{label}</p>
      <p className="mt-1 truncate text-2xl font-semibold tracking-tight tabular-nums sm:text-3xl">
        {value}
      </p>
      {hint && <p className="text-muted-foreground mt-1 truncate text-xs">{hint}</p>}
    </div>
  );
}

/** Four headline numbers over the last 12 months, from the history. */
export function KpiRow({ stats, currentMonth }: { stats: OverviewStats; currentMonth: { year: number; month: number } }) {
  const t = useTranslations("Overview");
  const format = useFormatter();
  const monthName = (year: number, month: number, width: "long" | "short" = "long") =>
    format.dateTime(new Date(Date.UTC(year, month - 1, 15)), { month: width, timeZone: "UTC" });
  const pct = (n: number) => format.number(n, { style: "percent", maximumFractionDigits: 0 });
  const record = stats.recordMonth;
  const prev = record
    ? record.month === 1
      ? { year: record.year - 1, month: 12 }
      : { year: record.year, month: record.month - 1 }
    : null;

  return (
    <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
      <Kpi
        label={t("kpiListens")}
        value={format.number(stats.listenCount)}
        hint={t("kpiPerDay", { count: Math.round(stats.perDay) })}
      />
      <Kpi
        label={t("kpiArtists")}
        value={format.number(stats.distinctArtists)}
        hint={t("kpiArtistsThisMonth", {
          count: stats.distinctArtistsThisMonth,
          month: monthName(currentMonth.year, currentMonth.month),
        })}
      />
      <Kpi
        label={t("kpiTop10")}
        value={stats.listenCount > 0 ? pct(stats.top10Share) : t("kpiNone")}
        hint={
          stats.listenCount > 0
            ? t("kpiTop10Rest", { others: stats.otherArtists, share: pct(1 - stats.top10Share) })
            : undefined
        }
      />
      <Kpi
        label={t("kpiRecord")}
        value={
          record
            ? t("kpiRecordValue", { month: monthName(record.year, record.month, "short"), count: record.count })
            : t("kpiNone")
        }
        hint={
          record && prev && record.changeVsPrevious !== null
            ? t("kpiRecordChange", {
                change: format.number(record.changeVsPrevious, {
                  style: "percent",
                  maximumFractionDigits: 0,
                  signDisplay: "exceptZero",
                }),
                month: monthName(prev.year, prev.month),
              })
            : undefined
        }
      />
    </div>
  );
}
