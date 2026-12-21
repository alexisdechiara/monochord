"use client";

import { useState } from "react";
import { useFormatter, useTranslations } from "next-intl";
const DAYS = [
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
  "Sunday",
] as const;

type DailyActivity = Record<string, Array<{ hour: number; listen_count: number }>>;

/**
 * Weekday × hour grid. Hovering or tapping a cell puts its day, hour and
 * count in the line above the grid (instead of a tooltip that a finger
 * hides); at rest that line gives the total and the busiest slot.
 */
export function DailyHeatmap({ data }: { data: DailyActivity }) {
  const t = useTranslations("Stats");
  const format = useFormatter();
  const [focus, setFocus] = useState<{ day: (typeof DAYS)[number]; hour: number; count: number } | null>(null);
  // 2024-01-01 was a Monday: offset from it to get a localized weekday.
  const weekday = (day: (typeof DAYS)[number], width: "short" | "long") =>
    format.dateTime(new Date(Date.UTC(2024, 0, 1 + DAYS.indexOf(day))), {
      weekday: width,
      timeZone: "UTC",
    });
  const days = DAYS.filter((d) => data[d]);
  if (days.length === 0) {
    return (
      <p className="text-muted-foreground py-8 text-center text-sm">
        {t("noDailyActivity")}
      </p>
    );
  }

  let max = 1;
  for (const day of days) {
    for (const slot of data[day]) {
      if (slot.listen_count > max) max = slot.listen_count;
    }
  }

  function intensity(count: number): string {
    if (count === 0) return "bg-muted/30";
    const ratio = count / max;
    if (ratio < 0.15) return "bg-chart-1/15";
    if (ratio < 0.35) return "bg-chart-1/30";
    if (ratio < 0.6) return "bg-chart-1/55";
    if (ratio < 0.85) return "bg-chart-1/75";
    return "bg-chart-1";
  }

  let busiest: { day: (typeof DAYS)[number]; hour: number; count: number } | null = null;
  for (const day of days) {
    for (const slot of data[day]) {
      if (slot.listen_count > 0 && (!busiest || slot.listen_count > busiest.count)) {
        busiest = { day, hour: slot.hour, count: slot.listen_count };
      }
    }
  }
  const hourLabel = (h: number) =>
    format.dateTime(new Date(Date.UTC(2024, 0, 1, h)), { hour: "numeric", timeZone: "UTC" });

  const total = days.reduce(
    (sum, d) => sum + data[d].reduce((s, h) => s + h.listen_count, 0),
    0,
  );

  return (
    <div className="border-border/60 rounded-xl border p-4">
      <div className="text-muted-foreground mb-3 min-h-5 text-sm" aria-live="polite">
        {focus ? (
          <span>
            <span className="text-foreground inline-block font-medium first-letter:uppercase">
              {t("heatmapFocus", { day: weekday(focus.day, "long"), hour: hourLabel(focus.hour) })}
            </span>{" "}
            · <span className="text-foreground tabular-nums">{t("heatmapCount", { count: focus.count })}</span>
          </span>
        ) : (
          <span>
            <span className="text-foreground tabular-nums">{format.number(total)}</span>{" "}
            {t("heatmapLegend", { count: total })}
            {busiest && (
              <>
                {" · "}
                {t("heatmapBusiest", { day: weekday(busiest.day, "long"), hour: hourLabel(busiest.hour) })}
              </>
            )}
          </span>
        )}
      </div>
      <div className="overflow-x-auto" onPointerLeave={() => setFocus(null)}>
        <div
          className="grid gap-1 text-xs"
          style={{
            gridTemplateColumns: "auto repeat(24, minmax(12px, 1fr))",
          }}
        >
          <div />
          {Array.from({ length: 24 }).map((_, h) => (
            <div
              key={h}
              className="text-muted-foreground/70 text-center tabular-nums"
            >
              {h % 6 === 0 ? h : ""}
            </div>
          ))}
          {days.map((day) => (
            <div key={day} className="contents">
              <div className="text-muted-foreground pr-2 text-right">
                {weekday(day, "short")}
              </div>
              {Array.from({ length: 24 }).map((_, hour) => {
                const slot = data[day].find((s) => s.hour === hour);
                const count = slot?.listen_count ?? 0;
                return (
                  <div
                    key={hour}
                    className={`aspect-square rounded-[3px] ${intensity(count)} ${
                      focus?.day === day && focus.hour === hour ? "ring-foreground/60 ring-2" : ""
                    }`}
                    onPointerEnter={() => setFocus({ day, hour, count })}
                    onClick={() => setFocus({ day, hour, count })}
                    title={t("heatmapCell", { day: weekday(day, "long"), hour, count })}
                  />
                );
              })}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
