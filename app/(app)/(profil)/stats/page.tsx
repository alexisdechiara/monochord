import { Suspense, type ReactNode } from "react";
import { cookies } from "next/headers";
import { getGenreActivityStat } from "@/lib/lb-stats";
import { StatState } from "@/components/achordion/stat-state";
import { PageShell } from "@/components/achordion/page-shell";
import { PeriodPicker } from "@/components/achordion/period-picker";
import { TopArtistsList } from "@/components/achordion/top-artists-list";
import { TopAlbumsGrid } from "@/components/achordion/top-albums-grid";
import { TopTracksList } from "@/components/achordion/top-tracks-list";
import { activityMetrics } from "@/lib/stats-metrics";
import { ListeningActivityChart, type ActivityBar } from "@/components/achordion/listening-activity-chart";
import { DailyHeatmap } from "@/components/achordion/daily-heatmap";
import { Skeleton } from "@/components/ui/skeleton";
import { profileMetadata } from "@/lib/profile-metadata";
import { ownerUsername } from "@/lib/owner-name";
import { getFormatter, getTranslations } from "next-intl/server";
import { getListenHistory } from "@/lib/listen-history";
import { makeLocalizer, peakHour } from "@/lib/overview-stats";
import { nowSeconds, topsOf } from "@/lib/listen-aggregate";
import { displayTimeZone } from "@/lib/display-timezone";
import { fadingArtists, hourHistogram, listensBetween } from "@/lib/stats-history";
import { periodChange } from "@/lib/stats-headline";
import {
  bucketize,
  granularityOf,
  historyRace,
  lbRangeOf,
  newcomers,
  parsePeriod,
  periodWindow,
  PERIOD_COOKIE,
  weekHourGrid,
  type StatsPeriod,
} from "@/lib/stats-period";
import type { StatRange } from "@/lib/types/stat-range";
import { CardNotice, OverviewCard } from "@/components/achordion/overview/overview-card";
import { HourClock } from "@/components/achordion/overview/hour-clock";
import { GenreBar } from "@/components/achordion/overview/genre-bar";
import { HistoryStatusNote } from "@/components/achordion/history-status";
import { StatsHeadline } from "@/components/achordion/stats/stats-headline";
import { FadingList, OriginsSection, RaceLeader, RaceSection } from "@/components/achordion/stats/stats-sections";

interface PageParams {
  searchParams: Promise<{ period?: string; range?: string }>;
}

export async function generateMetadata() {
  const t = await getTranslations("Tabs");
  return profileMetadata("stats", {}, t("stats"));
}

async function GenresSection({ name, range }: { name: string; range: StatRange }) {
  const result = await getGenreActivityStat(name, range);
  return <StatState result={result}>{(d) => <GenreBar entries={d} />}</StatState>;
}

function ListSkeleton({ rows = 8 }: { rows?: number }) {
  return (
    <ol className="border-border/60 divide-border/60 divide-y rounded-xl border px-4">
      {Array.from({ length: rows }).map((_, i) => (
        <li key={i} className="flex items-center gap-3 py-3">
          <Skeleton className="size-4" />
          <Skeleton className="h-4 flex-1" />
          <Skeleton className="h-3 w-12" />
        </li>
      ))}
    </ol>
  );
}

function Group({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  return (
    <section id={id} aria-labelledby={`${id}-heading`} className="scroll-mt-28 space-y-4">
      <h2 id={`${id}-heading`} className="text-muted-foreground text-xs font-medium tracking-wide uppercase">
        {title}
      </h2>
      {children}
    </section>
  );
}

/**
 * Stats of one period: a sentence that concludes, on the right of the
 * period picker, then the cards. Everything countable (activity, hours, week
 * grid, tops, race, fading artists) comes from the cached history over
 * the same window, so the page shows one total. Only genres and artist
 * countries come from ListenBrainz, and their cards say which period
 * ListenBrainz computed.
 */
export default async function StatsPage({ searchParams }: PageParams) {
  const name = ownerUsername();
  const params = await searchParams;
  // No period in the URL: reuse the one this visitor picked last time.
  const remembered = params.period ?? params.range
    ? undefined
    : await cookies().then((c) => c.get(PERIOD_COOKIE)?.value).catch(() => undefined);
  const period: StatsPeriod = parsePeriod(params.period ?? params.range ?? remembered);
  const [t, format, { listens: history, status }] = await Promise.all([
    getTranslations("Stats"),
    getFormatter(),
    getListenHistory(),
  ]);

  const tz = displayTimeZone();
  const now = nowSeconds();
  const oldest = history.length ? history[history.length - 1].ts : null;
  const win = periodWindow(period, now, tz, oldest);
  const inRange = listensBetween(history, win.start, win.end);
  const hasHistory = history.length > 0;

  const dateRange = (start: number, end: number) =>
    format.dateTimeRange(new Date(start * 1000), new Date((end - 1) * 1000), {
      day: "numeric",
      month: "short",
      year: "numeric",
      timeZone: tz,
    });
  const windowLabel = dateRange(Math.max(win.start, oldest ?? win.start), win.end);
  const fromHistory = t("sourceHistory", { range: windowLabel });

  // Activity bars and race units share the same buckets.
  const granularity = granularityOf(win.start, win.end);
  const buckets = bucketize(inRange, win.start, win.end, tz, granularity);
  const short = (ts: number) =>
    format.dateTime(
      new Date(ts * 1000),
      granularity === "day"
        ? { day: "numeric", month: "short", timeZone: tz }
        : granularity === "month"
          ? { month: "short", timeZone: tz }
          : { year: "numeric", timeZone: tz },
    );
  const long = (ts: number) =>
    format.dateTime(
      new Date(ts * 1000),
      granularity === "day"
        ? { weekday: "long", day: "numeric", month: "long", timeZone: tz }
        : granularity === "month"
          ? { month: "long", year: "numeric", timeZone: tz }
          : { year: "numeric", timeZone: tz },
    );
  const bars: ActivityBar[] = buckets.map((b) => ({
    start: b.start,
    label: short(b.start),
    longLabel: long(b.start),
  }));
  // Last week, month and year are over; every other period runs until now.
  const ongoing = win.end === now;
  const metrics = activityMetrics(inRange, buckets);
  // The window before, cut the same way so it lines up bucket for bucket.
  const previous =
    win.hasPrevious && period !== "all_time"
      ? {
          metrics: activityMetrics(
            listensBetween(history, win.prevStart, win.prevEnd),
            bucketize([], win.prevStart, win.prevEnd, tz, granularity),
          ),
          label: dateRange(win.prevStart, win.prevEnd),
        }
      : null;

  const localize = makeLocalizer(tz);
  const hours = hourHistogram(inRange, (ts) => localize(ts).h);
  const peak = peakHour(hours);
  const hourName = (h: number) =>
    format.dateTime(new Date(Date.UTC(2024, 0, 1, h)), { hour: "numeric", timeZone: "UTC" });
  const tops = topsOf(inRange, 15);
  const race = historyRace(inRange, win.start, win.end, tz);
  // fadingArtists reads start 0 as "all time": last 12 months vs the 12 before.
  const fading = fadingArtists(history, { ...win, start: period === "all_time" ? 0 : win.start });
  const fresh = status.complete && period !== "all_time" ? newcomers(history, win.start, win.end) : [];
  const lbRange = lbRangeOf(period);
  const fromLb = t("sourceLb", { period: t(`range.${lbRange}`) });
  const historyNote = status.state !== "ready" ? <HistoryStatusNote status={status} className="mt-2" /> : null;
  const pending = <CardNotice>{t("historyPending")}</CardNotice>;

  return (
    <PageShell className="space-y-10 pt-6">
      <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
        <div className="shrink-0">
          <PeriodPicker active={period} />
        </div>
        {hasHistory && (
          <StatsHeadline
            period={period}
            win={win}
            count={inRange.length}
            days={Math.max(1, (win.end - Math.max(win.start, oldest ?? win.start)) / 86_400)}
            change={periodChange(history, period, win, inRange.length)}
            timeZone={tz}
          />
        )}
      </div>

      <Group id="activity" title={t("sections.activity")}>
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
          <OverviewCard
            as="h3"
            id="over-time"
            title={t(`overTime.${granularity}`)}
            subtitle={hasHistory && ongoing ? t("overTime.ongoing", { unit: granularity }) : undefined}
            footer={hasHistory ? fromHistory : undefined}
          >
            {hasHistory ? (
              <ListeningActivityChart bars={bars} metrics={metrics} previous={previous} ongoing={ongoing} />
            ) : (
              pending
            )}
            {historyNote}
          </OverviewCard>
          <OverviewCard as="h3" id="when" title={t("when.title")} footer={hasHistory ? fromHistory : undefined}>
            {hasHistory && inRange.length > 0 ? (
              <HourClock
                hours={hours}
                summary={
                  peak !== null
                    ? t("when.summary", { hour: hourName(peak), count: hours[peak], total: inRange.length })
                    : undefined
                }
              />
            ) : hasHistory ? (
              <CardNotice>{t("when.empty")}</CardNotice>
            ) : (
              pending
            )}
          </OverviewCard>
        </div>
        <OverviewCard as="h3" id="week-hours" title={t("heatmap")} footer={hasHistory ? fromHistory : undefined}>
          {hasHistory ? <DailyHeatmap data={weekHourGrid(inRange, tz)} /> : pending}
        </OverviewCard>
      </Group>

      <Group id="tops" title={t("sections.tops")}>
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          <OverviewCard as="h3" id="top-artists" title={t("topArtists")} footer={hasHistory ? fromHistory : undefined}>
            {hasHistory ? <TopArtistsList artists={tops.artists} /> : pending}
          </OverviewCard>
          <OverviewCard as="h3" id="top-tracks" title={t("topTracks")} footer={hasHistory ? fromHistory : undefined}>
            {hasHistory ? <TopTracksList tracks={tops.tracks} /> : pending}
          </OverviewCard>
        </div>
        <OverviewCard as="h3" id="top-albums" title={t("topAlbums")} footer={hasHistory ? fromHistory : undefined}>
          {hasHistory ? <TopAlbumsGrid albums={tops.albums.slice(0, 12)} /> : pending}
        </OverviewCard>
      </Group>

      <Group id="evolution" title={t("sections.evolution")}>
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
          <OverviewCard
            as="h3"
            id="race"
            title={t("race.title")}
            subtitle={t("race.subtitle")}
            action={hasHistory ? <RaceLeader race={race} /> : undefined}
            footer={hasHistory ? fromHistory : undefined}
          >
            {hasHistory ? <RaceSection race={race} units={buckets.map((b) => short(b.start))} /> : pending}
          </OverviewCard>
          <OverviewCard as="h3" id="fading" title={t("fading.title")} subtitle={t("fading.subtitle")}>
            {hasHistory ? (
              <FadingList artists={fading} fresh={fresh} hasPrevious={win.hasPrevious} />
            ) : (
              pending
            )}
            {historyNote}
          </OverviewCard>
        </div>
      </Group>

      <Group id="tastes" title={t("sections.tastes")}>
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          <OverviewCard as="h3" id="genres" title={t("genres")} footer={fromLb}>
            <Suspense key={`genres-${lbRange}`} fallback={<Skeleton className="h-24 w-full rounded-xl" />}>
              <GenresSection name={name} range={lbRange} />
            </Suspense>
          </OverviewCard>
          <OverviewCard as="h3" id="origins" title={t("origins.title")} footer={fromLb}>
            <Suspense key={`origins-${lbRange}`} fallback={<ListSkeleton rows={6} />}>
              <OriginsSection name={name} range={lbRange} />
            </Suspense>
          </OverviewCard>
        </div>
      </Group>
    </PageShell>
  );
}
