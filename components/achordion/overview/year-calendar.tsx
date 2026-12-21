"use client";

import { useRef, useState, type CSSProperties, type KeyboardEvent } from "react";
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

/** Weeks shown below 640 px: the last six months fit a phone without scrolling. */
const PHONE_WEEKS = 26;

/**
 * Rolling year of listens, one cell per day, weeks as columns. Every
 * day is a button: hover, focus or tap names it under the grid, and the
 * arrow keys move between days (one roving tab stop for the grid).
 * The grid fills the card's width: weeks share the width equally and
 * each day stays square, so the height follows. Below 640 px only the
 * last six months are shown.
 */
export function YearCalendar({ days, summary }: { days: CalendarDay[]; summary: string }) {
  const t = useTranslations("Overview");
  const format = useFormatter();
  const [selected, setSelected] = useState<number | null>(null);
  const [focusIndex, setFocusIndex] = useState(days.length - 1);
  const cells = useRef<Array<HTMLButtonElement | null>>([]);

  const max = days.reduce((m, d) => Math.max(m, d.count), 0);
  const weeks = Math.ceil(days.length / 7);
  const firstPhoneWeek = Math.max(0, weeks - PHONE_WEEKS);
  const dateLabel = (date: string) =>
    format.dateTime(new Date(`${date}T12:00:00Z`), {
      weekday: "long",
      day: "numeric",
      month: "long",
      year: "numeric",
      timeZone: "UTC",
    });
  const cellLabel = (d: CalendarDay) => t("calendarHover", { date: dateLabel(d.date), count: d.count });

  // A month label sits over the week holding that month's first day.
  const monthLabels: Array<{ week: number; label: string; narrow: string }> = [];
  for (let w = 0; w < weeks; w++) {
    const first = days[w * 7];
    if (first && Number(first.date.slice(8, 10)) <= 7) {
      monthLabels.push({
        week: w,
        label: format.dateTime(new Date(`${first.date}T12:00:00Z`), { month: "short", timeZone: "UTC" }),
        // Phones have about 2 px per week: a letter fits, "janv." doesn't.
        narrow: format.dateTime(new Date(`${first.date}T12:00:00Z`), { month: "narrow", timeZone: "UTC" }),
      });
    }
  }
  // Monday, Wednesday, Friday and Sunday rows get a one-letter label.
  const dayLetters = [0, 1, 2, 3, 4, 5, 6].map((i) =>
    i % 2 === 0
      ? format.dateTime(new Date(Date.UTC(2024, 0, 1 + i)), { weekday: "narrow", timeZone: "UTC" })
      : "",
  );

  function move(e: KeyboardEvent<HTMLButtonElement>, i: number) {
    const step =
      e.key === "ArrowUp" ? -1 : e.key === "ArrowDown" ? 1 : e.key === "ArrowLeft" ? -7 : e.key === "ArrowRight" ? 7 : 0;
    const target =
      e.key === "Home" ? 0 : e.key === "End" ? days.length - 1 : step ? i + step : null;
    if (target === null) return;
    e.preventDefault();
    const next = Math.min(days.length - 1, Math.max(0, target));
    setFocusIndex(next);
    setSelected(next);
    cells.current[next]?.focus();
  }

  const shown = selected !== null ? days[selected] : null;
  const ranges = calendarLevelRanges(max);
  // Week columns: every week on a large screen, the last six months on a phone.
  const columns = {
    "--weeks-all": `repeat(${weeks}, minmax(0, 1fr))`,
    "--weeks-phone": `repeat(${weeks - firstPhoneWeek}, minmax(0, 1fr))`,
  } as CSSProperties;
  const labelRow = (from: number, className: string, narrow = false) => (
    <div
      className={cn("text-muted-foreground grid gap-x-[2px] text-xs leading-4 sm:gap-x-[3px]", className)}
      style={{ gridTemplateColumns: `repeat(${weeks - from}, minmax(0, 1fr))` }}
      aria-hidden
    >
      {monthLabels
        .filter((m) => m.week >= from)
        .map((m) => (
          <span key={m.week} style={{ gridColumnStart: m.week - from + 1 }} className="whitespace-nowrap">
            {narrow ? m.narrow : m.label}
          </span>
        ))}
    </div>
  );

  return (
    <div className="min-w-0">
      <div className="pb-1">
        <div className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-1.5 gap-y-1">
          <span />
          <div>
            {labelRow(0, "max-sm:hidden")}
            {labelRow(firstPhoneWeek, "sm:hidden", true)}
          </div>
          <div
            className="text-muted-foreground grid grid-rows-7 gap-[2px] text-xs leading-none sm:gap-[3px]"
            aria-hidden
          >
            {dayLetters.map((l, i) => (
              <span key={i} className="flex items-center">
                {l}
              </span>
            ))}
          </div>
          <div
            role="group"
            aria-label={summary}
            className="grid grid-flow-col grid-rows-7 gap-[2px] [grid-template-columns:var(--weeks-phone)] sm:gap-[3px] sm:[grid-template-columns:var(--weeks-all)]"
            style={columns}
            onMouseLeave={() => setSelected(null)}
          >
            {days.map((d, i) => (
              <button
                key={d.date}
                ref={(el) => {
                  cells.current[i] = el;
                }}
                type="button"
                tabIndex={i === focusIndex ? 0 : -1}
                aria-label={cellLabel(d)}
                aria-pressed={selected === i}
                onMouseEnter={() => setSelected(i)}
                onFocus={() => {
                  setSelected(i);
                  setFocusIndex(i);
                }}
                onClick={() => setSelected(i)}
                onKeyDown={(e) => move(e, i)}
                className={cn(
                  "focus-visible:ring-ring aspect-square w-full rounded-[2px] outline-none focus-visible:ring-2 focus-visible:ring-offset-1",
                  selected === i && "ring-foreground ring-1",
                  Math.floor(i / 7) < firstPhoneWeek && "max-sm:hidden",
                  LEVEL_CLASS[calendarLevel(d.count, max)],
                )}
              />
            ))}
          </div>
        </div>
      </div>
      <div className="mt-3 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <p className="min-h-5 text-sm" aria-live="polite">
          {shown ? (
            cellLabel(shown)
          ) : (
            <span className="text-muted-foreground text-xs">
              <span className="pointer-coarse:hidden">{t("calendarHint")}</span>
              <span className="hidden pointer-coarse:inline">{t("calendarHintTouch")}</span>
            </span>
          )}
        </p>
        <div className="text-muted-foreground flex items-center gap-1 text-xs">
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
