import Link from "next/link";
import { useFormatter, useTranslations } from "next-intl";
import type { JournalYear } from "@/lib/listen-journal";
import { monthParam, type ListensMonth } from "@/lib/listens-query";
import { cn } from "@/lib/utils";

/** Years open from the start; the older ones unfold on demand. */
const OPEN_YEARS = 2;

/** Side column of /listens: every month with its listens, one click away. */
export function MonthRail({
  years,
  current,
  selected,
  hrefs,
}: {
  years: JournalYear[];
  /** Month of the first day on screen. */
  current: ListensMonth | null;
  selected: boolean;
  hrefs: Record<string, string>;
}) {
  const t = useTranslations("Listens.months");
  const format = useFormatter();
  const max = Math.max(1, ...years.flatMap((y) => y.months.map((m) => m.count)));
  return (
    <nav aria-label={t("title")} className="text-sm">
      <p className="text-muted-foreground px-2 text-sm font-medium">{t("title")}</p>
      {years.map((year, i) => (
        <details key={year.y} open={i < OPEN_YEARS || year.y === current?.y} className="mt-3">
          <summary className="hover:bg-muted/60 flex cursor-pointer items-baseline justify-between rounded-md px-2 py-1 font-semibold">
            {year.y}
            <span className="text-muted-foreground text-xs font-normal tabular-nums">
              {format.number(year.count)}
            </span>
          </summary>
          <ul>
            {year.months.map((month) => {
              const active = month.y === current?.y && month.m === current.m;
              const date = new Date(Date.UTC(month.y, month.m - 1, 15));
              const name = format.dateTime(date, { month: "long", year: "numeric", timeZone: "UTC" });
              return (
                <li key={month.m}>
                  <Link
                    href={hrefs[monthParam(month)]}
                    prefetch={false}
                    aria-current={active && selected ? "true" : undefined}
                    aria-label={t("link", { month: name, count: month.count })}
                    className={cn(
                      "hover:bg-muted/60 grid grid-cols-[2.75rem_minmax(0,1fr)_2.75rem] items-center gap-2 rounded-md px-2 py-1 text-xs pointer-coarse:min-h-11",
                      active ? "bg-muted font-medium" : "text-muted-foreground",
                    )}
                  >
                    <span>{format.dateTime(date, { month: "short", timeZone: "UTC" })}</span>
                    <span className="bg-muted h-1.5 overflow-hidden rounded-full">
                      <span
                        className={cn("block h-full rounded-full", active ? "bg-primary" : "bg-primary/50")}
                        style={{ width: `${(month.count / max) * 100}%` }}
                      />
                    </span>
                    <span className="text-right tabular-nums">{format.number(month.count)}</span>
                  </Link>
                </li>
              );
            })}
          </ul>
        </details>
      ))}
    </nav>
  );
}
