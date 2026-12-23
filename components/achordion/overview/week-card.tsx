import { useFormatter, useTranslations } from "next-intl";
import type { OverviewStats } from "@/lib/overview-stats";
import { cn } from "@/lib/utils";

/**
 * The last 7 days: one number, how it compares, one bar a day (today,
 * unfinished, dashed). The bars are beside the number in a wide card and on
 * phones, under it in a narrow column.
 */
export function WeekCard({ week, today }: { week: OverviewStats["week"]; today: { y: number; m: number; d: number } }) {
  const t = useTranslations("Overview");
  const format = useFormatter();
  const max = Math.max(1, ...week.days);
  const change = week.count - week.previous;
  const day = (i: number) => new Date(Date.UTC(today.y, today.m - 1, today.d - (week.days.length - 1 - i), 12));
  return (
    <section
      id="week"
      aria-labelledby="week-title"
      className="border-border/60 bg-card @container flex min-w-0 flex-col rounded-xl border p-4 sm:p-6"
    >
      <div className="flex flex-1 items-end justify-between gap-6 @max-[16rem]:flex-col @max-[16rem]:items-stretch lg:@max-2xl:flex-col lg:@max-2xl:items-stretch">
        <div className="min-w-0">
          <h2 id="week-title" className="text-muted-foreground text-sm font-medium">
            {t("kpiWeek")}
          </h2>
          <p className="mt-1 flex items-baseline gap-2">
            <span className="text-4xl font-semibold tracking-tight tabular-nums lg:text-5xl">{format.number(week.count)}</span>
            <span className="text-muted-foreground">{t("kpiWeekUnit", { count: week.count })}</span>
          </p>
          <p className="text-muted-foreground mt-1 text-sm">
            {week.previous === 0
              ? t("kpiWeekNoPrevious")
              : t("weekChange", { change: change > 0 ? "more" : change < 0 ? "fewer" : "same", count: Math.abs(change) })}
          </p>
        </div>
        <ol className="grid w-full max-w-56 shrink-0 grid-cols-7 gap-1.5 @max-[16rem]:max-w-none max-sm:max-w-36 sm:gap-2 @2xl:max-w-md lg:@max-2xl:max-w-none">
          {week.days.map((count, i) => {
            const isToday = i === week.days.length - 1;
            return (
              <li key={i} className="flex min-w-0 flex-col items-center gap-1.5">
                <span className="sr-only">
                  {t("weekDay", { day: format.dateTime(day(i), { weekday: "long", timeZone: "UTC" }), count })}
                </span>
                <span aria-hidden className="flex h-16 w-full items-end lg:h-24">
                  <span
                    className={cn(
                      "w-full rounded-sm",
                      isToday ? "border-chart-1 bg-chart-1/10 border border-dashed" : "bg-chart-1",
                    )}
                    style={{ height: `max(${(count / max) * 100}%, ${count > 0 ? 4 : 2}px)`, opacity: count === 0 && !isToday ? 0.3 : 1 }}
                  />
                </span>
                <span aria-hidden className="text-muted-foreground text-xs leading-none">
                  {format.dateTime(day(i), { weekday: "narrow", timeZone: "UTC" })}
                </span>
              </li>
            );
          })}
        </ol>
      </div>
    </section>
  );
}
