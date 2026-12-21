import { useFormatter, useTranslations } from "next-intl";
import { peakHour } from "@/lib/overview-stats";

const SIZE = 200;
const C = SIZE / 2;
const R0 = 28;
const R1 = 92;
/** Room around the dial for the hour labels, which sit outside the wedges. */
const LABEL_ROOM = 14;

function wedge(hour: number, r: number): string {
  // Midnight at the top, clockwise; a small gap between wedges.
  const a0 = ((hour / 24) * 360 - 90 + 1.2) * (Math.PI / 180);
  const a1 = (((hour + 1) / 24) * 360 - 90 - 1.2) * (Math.PI / 180);
  const p = (rad: number, a: number) => `${(C + rad * Math.cos(a)).toFixed(2)} ${(C + rad * Math.sin(a)).toFixed(2)}`;
  return `M ${p(R0, a0)} L ${p(r, a0)} A ${r} ${r} 0 0 1 ${p(r, a1)} L ${p(R0, a1)} A ${R0} ${R0} 0 0 0 ${p(R0, a0)} Z`;
}

/** Radial 24-hour clock of listens; the peak hour is drawn solid. */
export function HourClock({ hours, summary: summaryText }: { hours: number[]; summary?: string }) {
  const t = useTranslations("Overview");
  const format = useFormatter();
  const hourLabel = (h: number) =>
    format.dateTime(new Date(Date.UTC(2024, 0, 1, h)), { hour: "numeric", timeZone: "UTC" });
  const max = Math.max(1, ...hours);
  const peak = peakHour(hours);
  let low = 0;
  hours.forEach((n, h) => {
    if (n < hours[low]) low = h;
  });
  const summary =
    summaryText ??
    (peak === null
      ? ""
      : t("hoursSummary", { hour: hourLabel(peak), count: hours[peak], low: hourLabel(low) }));

  return (
    <figure className="flex min-w-0 flex-1 flex-col items-center gap-2">
      <svg viewBox={`${-LABEL_ROOM} ${-LABEL_ROOM} ${SIZE + LABEL_ROOM * 2} ${SIZE + LABEL_ROOM * 2}`} className="h-auto w-full max-w-[220px]" aria-hidden>
        <circle cx={C} cy={C} r={R1} className="fill-none stroke-border" strokeDasharray="2 4" />
        {hours.map((n, h) => (
          <path
            key={h}
            d={wedge(h, R0 + 2 + ((R1 - R0 - 2) * n) / max)}
            className={h === peak ? "fill-chart-1" : "fill-chart-1/35"}
          />
        ))}
        {[0, 6, 12, 18].map((h) => {
          const a = ((h / 24) * 360 - 90) * (Math.PI / 180);
          const r = R1 + 12;
          return (
            <text
              key={h}
              x={C + r * Math.cos(a)}
              y={C + r * Math.sin(a)}
              textAnchor="middle"
              dominantBaseline="central"
              className="fill-muted-foreground text-[13px]"
            >
              {h}
            </text>
          );
        })}
      </svg>
      {peak !== null && (
        <p className="text-sm font-medium">{t("hoursPeak", { hour: hourLabel(peak) })}</p>
      )}
      <figcaption className="sr-only">{summary}</figcaption>
    </figure>
  );
}
