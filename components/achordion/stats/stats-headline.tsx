import Link from "next/link";
import { useFormatter, useTranslations } from "next-intl";
import { artistHref } from "@/lib/entity-links";
import type { PeriodChange, PeriodLeader, PeriodPeak } from "@/lib/stats-headline";
import type { Granularity, PeriodWindow, StatsPeriod } from "@/lib/stats-period";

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

function Figure({ value, label, hint }: { value: React.ReactNode; label: string; hint?: string | null }) {
  return (
    <div className="flex min-w-0 flex-col">
      <dt className="order-2 mt-1 text-sm">{label}</dt>
      <dd className="order-1 truncate text-2xl leading-8 font-semibold tracking-tight tabular-nums sm:text-[28px]">
        {value}
      </dd>
      {hint && <dd className="text-muted-foreground order-3 text-xs">{hint}</dd>}
    </div>
  );
}

/** Time, artists, peak hour and leading artist of the period. */
export function StatsFigures({
  hours,
  artists,
  newArtists,
  days,
  peak,
  leader,
  start,
  granularity,
  timeZone,
}: {
  hours: number;
  artists: number;
  /** Null when the history can't tell who is new. */
  newArtists: number | null;
  days: number;
  peak: PeriodPeak | null;
  leader: PeriodLeader | null;
  start: number;
  granularity: Granularity;
  timeZone: string;
}) {
  const t = useTranslations("Stats");
  const format = useFormatter();
  // 2024-01-01 was a Monday.
  const fixed = (day: number, hour: number) => new Date(Date.UTC(2024, 0, 1 + day, hour));
  const since = (ts: number) => {
    // Within the first day: the lead never changed hands.
    if (ts - start < 86_400) return t("kpi.leadAll");
    const date = new Date(ts * 1000);
    if (granularity === "day") {
      return t("kpi.leadDay", { since: format.dateTime(date, { day: "numeric", month: "long", timeZone }) });
    }
    return t("kpi.lead", {
      since: format.dateTime(date, {
        month: "long",
        ...(granularity === "year" ? { year: "numeric" } : {}),
        timeZone,
      }),
    });
  };
  return (
    <section aria-label={t("kpi.label")} className="border-border/60 border-y py-6">
      <dl className="grid grid-cols-2 gap-x-4 gap-y-6 lg:grid-cols-4">
        <Figure
          value={t("kpi.hours", { n: format.number(hours, { maximumFractionDigits: hours < 10 ? 1 : 0 }) })}
          label={t("kpi.music")}
          hint={t("kpi.perDay", { n: format.number(Math.round((hours * 60) / days)) })}
        />
        <Figure
          value={format.number(artists)}
          label={t("kpi.artists", { count: artists })}
          hint={newArtists ? t("kpi.new", { count: newArtists }) : null}
        />
        {peak && (
          <Figure
            value={format.dateTime(fixed(0, peak.hour), { hour: "numeric", timeZone: "UTC" })}
            label={t("kpi.peak")}
            hint={t("kpi.peakDay", {
              day: format.dateTime(fixed(peak.weekday, 12), { weekday: "long", timeZone: "UTC" }),
            })}
          />
        )}
        {leader && (
          <Figure
            value={
              <Link
                href={artistHref({ mbid: leader.mbid, name: leader.name })}
                prefetch={false}
                className="hover:underline"
              >
                {leader.name}
              </Link>
            }
            label={since(leader.since)}
            hint={t("listensCount", { count: leader.count })}
          />
        )}
      </dl>
    </section>
  );
}
