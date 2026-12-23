import { useFormatter, useTranslations } from "next-intl";
import type { PeriodChange } from "@/lib/stats-headline";
import type { PeriodWindow, StatsPeriod } from "@/lib/stats-period";

const strong = (text: string) =>
  function Strong() {
    return <span className="text-primary">{text}</span>;
  };

/** The page's conclusion, in a sentence, on the right of the period picker. */
export function StatsHeadline({
  period,
  win,
  count,
  days,
  change,
  timeZone,
}: {
  period: StatsPeriod;
  win: PeriodWindow;
  count: number;
  /** Days the period has covered so far. */
  days: number;
  change: PeriodChange | null;
  timeZone: string;
}) {
  const t = useTranslations("Stats.headline");
  const format = useFormatter();
  const name = (ts: number, part: "month" | "year") =>
    format.dateTime(new Date(ts * 1000), { [part]: part === "month" ? "long" : "numeric", timeZone });
  const perDay = count / days;
  return (
    <p className="text-lg leading-snug font-semibold tracking-tight sm:text-[22px] sm:leading-[29px]">
      <span className="block">
        {t(`count.${period}`, { count, month: name(win.start, "month"), year: name(win.start, "year") })},
      </span>
      <span className="block">
        {change && period !== "all_time"
          ? t.rich(`change.${period}`, {
              direction: change.direction,
              before: name(win.prevStart, period === "this_year" || period === "year" ? "year" : "month"),
              b: strong(t("amount", { direction: change.direction, pct: format.number(change.pct) })),
            })
          : t.rich("average", {
              b: strong(
                t("averageAmount", {
                  n: format.number(perDay, { maximumFractionDigits: perDay < 10 ? 1 : 0 }),
                  count: Math.round(perDay * 10) / 10,
                }),
              ),
            })}
      </span>
    </p>
  );
}
