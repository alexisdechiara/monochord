import { Suspense } from "react";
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
import { nowSeconds, topsOf } from "@/lib/listen-aggregate";
import { displayTimeZone } from "@/lib/display-timezone";
import { fadingArtists, listensBetween } from "@/lib/stats-history";
import { periodChange, periodLeader, periodPeak } from "@/lib/stats-headline";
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
import { GenreBar } from "@/components/achordion/overview/genre-bar";
import { HistoryStatusNote } from "@/components/achordion/history-status";
import { StatsFigures, StatsHeadline } from "@/components/achordion/stats/stats-headline";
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

/**
 * Stats of one period, conclusion first: a sentence, four figures, then
 * the charts. Everything countable (activity, hours, week
 * grid, tops, race, fading artists) comes from the cached history over
 * the same window, so the page shows one total. Only genres and artist
 * countries come from ListenBrainz: the last line says so, and which
 * period ListenBrainz computed.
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

  const days = Math.max(1, (win.end - Math.max(win.start, oldest ?? win.start)) / 86_400);
  const tops = topsOf(inRange, 15);
  const race = historyRace(inRange, win.start, win.end, tz);
  // fadingArtists reads start 0 as "all time": last 12 months vs the 12 before.
  const fading = fadingArtists(history, { ...win, start: period === "all_time" ? 0 : win.start });
  const allFresh =
    status.complete && period !== "all_time" ? newcomers(history, win.start, win.end, Infinity) : null;
  const lbRange = lbRangeOf(period);
  const historyNote = status.state !== "ready" ? <HistoryStatusNote status={status} className="mt-2" /> : null;
  const pending = <CardNotice>{t("historyPending")}</CardNotice>;

  return (
    <PageShell className="space-y-12 pt-6">
      <div className="space-y-6">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div className="shrink-0">
            <PeriodPicker active={period} />
          </div>
          {hasHistory && (
            <StatsHeadline
              period={period}
              win={win}
              count={inRange.length}
              days={days}
              change={periodChange(history, period, win, inRange.length)}
              timeZone={tz}
            />
          )}
        </div>
        {inRange.length > 0 && (
          <StatsFigures
            hours={metrics.hours.total}
            artists={metrics.artists.total}
            newArtists={allFresh?.length ?? null}
            days={days}
            peak={periodPeak(inRange, tz)}
            leader={periodLeader(inRange)}
            start={win.start}
            granularity={granularity}
            timeZone={tz}
          />
        )}
      </div>

      <OverviewCard
        plain
        id="over-time"
        title={t(`overTime.${granularity}`)}
        subtitle={hasHistory && ongoing ? t("overTime.ongoing", { unit: granularity }) : undefined}
      >
        {hasHistory ? (
          <ListeningActivityChart bars={bars} metrics={metrics} previous={previous} ongoing={ongoing} />
        ) : (
          pending
        )}
        {historyNote}
      </OverviewCard>

      <div className="grid grid-cols-1 gap-x-12 gap-y-12 lg:grid-cols-[minmax(0,2.3fr)_minmax(0,1fr)]">
        <OverviewCard plain id="week-hours" title={t("heatmap")}>
          {hasHistory ? <DailyHeatmap data={weekHourGrid(inRange, tz)} /> : pending}
        </OverviewCard>
        <OverviewCard plain id="genres" title={t("genres")}>
          <Suspense key={`genres-${lbRange}`} fallback={<Skeleton className="h-24 w-full rounded-xl" />}>
            <GenresSection name={name} range={lbRange} />
          </Suspense>
        </OverviewCard>
      </div>

      <OverviewCard plain id="top-albums" title={t("topAlbums")}>
        {hasHistory ? <TopAlbumsGrid albums={tops.albums.slice(0, 6)} /> : pending}
      </OverviewCard>

      <div className="grid grid-cols-1 gap-x-12 gap-y-12 lg:grid-cols-2">
        <OverviewCard plain id="top-artists" title={t("topArtists")}>
          {hasHistory ? <TopArtistsList artists={tops.artists} /> : pending}
        </OverviewCard>
        <OverviewCard plain id="top-tracks" title={t("topTracks")}>
          {hasHistory ? <TopTracksList tracks={tops.tracks} /> : pending}
        </OverviewCard>
      </div>

      <OverviewCard
        plain
        id="race"
        title={t("race.title")}
        subtitle={t("race.subtitle")}
        action={hasHistory ? <RaceLeader race={race} /> : undefined}
      >
        {hasHistory ? <RaceSection race={race} units={buckets.map((b) => short(b.start))} /> : pending}
      </OverviewCard>

      <div className="grid grid-cols-1 gap-x-12 gap-y-12 lg:grid-cols-2">
        <OverviewCard plain id="fading" title={t("fading.title")} subtitle={t("fading.subtitle")}>
          {hasHistory ? (
            <FadingList artists={fading} fresh={allFresh?.slice(0, 5) ?? []} hasPrevious={win.hasPrevious} />
          ) : (
            pending
          )}
        </OverviewCard>
        <OverviewCard plain id="origins" title={t("origins.title")}>
          <Suspense key={`origins-${lbRange}`} fallback={<ListSkeleton rows={6} />}>
            <OriginsSection name={name} range={lbRange} />
          </Suspense>
        </OverviewCard>
      </div>

      {hasHistory && (
        <p className="border-border/60 text-muted-foreground border-t pt-6 text-xs">
          {t("source", { range: windowLabel, period: t(`range.${lbRange}`) })}
        </p>
      )}
    </PageShell>
  );
}
