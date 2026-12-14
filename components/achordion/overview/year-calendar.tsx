"use client";

import { useEffect, useRef, useState } from "react";
import { useFormatter, useTranslations } from "next-intl";
import {
  calendarLevel,
  calendarLevelRanges,
  type CalendarDay,
} from "@/lib/overview-stats";
import { cn } from "@/lib/utils";

const LEVEL_CLASS = [
  "bg-muted",
  "bg-chart-1/25",
  "bg-chart-1/50",
  "bg-chart-1/75",
  "bg-chart-1",
] as const;

/**
 * Rolling year of listens, one cell per day, weeks as columns (GitHub
 * style). Hovering a day names it below the grid; the grid itself is
 * one image for assistive tech, summarized by `summary`.
 */
export function YearCalendar({ days, summary }: { days: CalendarDay[]; summary: string }) {
  const t = useTranslations("Overview");
  const format = useFormatter();
  const [hovered, setHovered] = useState<CalendarDay | null>(null);
  // Narrow screens scroll the grid: start on the most recent weeks.
  const scroller = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = scroller.current;
    if (el) el.scrollLeft = el.scrollWidth;
  }, []);
  const max = days.reduce((m, d) => Math.max(m, d.count), 0);
  const weeks = Math.ceil(days.length / 7);
  const dateLabel = (date: string, month: "long" | "short" = "long") =>
    format.dateTime(new Date(`${date}T12:00:00Z`), {
      day: "numeric",
      month,
      year: month === "long" ? "numeric" : undefined,
      timeZone: "UTC",
    });

  // A month label sits over the week holding that month's first day.
  const monthLabels: Array<{ week: number; label: string }> = [];
  for (let w = 0; w < weeks; w++) {
    const first = days[w * 7];
    if (first && Number(first.date.slice(8, 10)) <= 7) {
      monthLabels.push({
        week: w,
        label: format.dateTime(new Date(`${first.date}T12:00:00Z`), {
          month: "short",
          timeZone: "UTC",
        }),
      });
    }
  }

  const ranges = calendarLevelRanges(max);

  return (
    <div className="min-w-0">
      <div ref={scroller} className="overflow-x-auto pb-1">
        <div className="inline-flex flex-col gap-1">
          <div
            className="text-muted-foreground grid text-[10px] leading-3"
            style={{ gridTemplateColumns: `repeat(${weeks}, 14px)` }}
            aria-hidden
          >
            {monthLabels.map((m) => (
              <span key={m.week} style={{ gridColumnStart: m.week + 1 }} className="whitespace-nowrap">
                {m.label}
              </span>
            ))}
          </div>
          <div
            role="img"
            aria-label={summary}
            className="grid grid-flow-col gap-[3px]"
            style={{ gridTemplateRows: "repeat(7, 11px)", gridAutoColumns: "11px" }}
            onMouseLeave={() => setHovered(null)}
          >
            {days.map((d) => (
              <span
                key={d.date}
                aria-hidden
                onMouseEnter={() => setHovered(d)}
                className={cn("rounded-[2px]", LEVEL_CLASS[calendarLevel(d.count, max)])}
              />
            ))}
          </div>
        </div>
      </div>
      <div className="mt-3 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <p className="text-muted-foreground min-h-4 text-xs" aria-live="polite">
          {hovered
            ? t("calendarHover", { date: dateLabel(hovered.date), count: hovered.count })
            : t("calendarHint")}
        </p>
        <div className="text-muted-foreground flex items-center gap-1 text-[11px]">
          <span>{t("calendarLess")}</span>
          <span className={cn("size-[11px] rounded-[2px]", LEVEL_CLASS[0])} />
          <span className="sr-only">{t("calendarLevel0")}</span>
          {ranges.map((r) => (
            <span key={r.level} className="contents">
              <span className={cn("size-[11px] rounded-[2px]", LEVEL_CLASS[r.level])} aria-hidden />
              <span className="sr-only">
                {r.level === 4
                  ? t("calendarLevelTop", { from: r.from })
                  : t("calendarLevelRange", { from: r.from, to: r.to })}
              </span>
            </span>
          ))}
          <span>{t("calendarMore")}</span>
        </div>
      </div>
    </div>
  );
}
