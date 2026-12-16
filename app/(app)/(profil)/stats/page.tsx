import { Suspense, type ReactNode } from "react";
import { STAT_RANGES, type StatRange } from "@/lib/types/stat-range";
import {
  getDailyActivityStat,
  getGenreActivityStat,
  getListeningActivityStat,
  getTopArtistsStat,
  getTopRecordingsStat,
  getTopReleaseGroupsStat,
} from "@/lib/lb-stats";
import { StatState } from "@/components/achordion/stat-state";
import { PageShell } from "@/components/achordion/page-shell";
import { StatRangePicker } from "@/components/achordion/stat-range-picker";
import { TopArtistsList } from "@/components/achordion/top-artists-list";
import { TopAlbumsGrid } from "@/components/achordion/top-albums-grid";
import { TopTracksList } from "@/components/achordion/top-tracks-list";
import { ListeningActivityChart } from "@/components/achordion/listening-activity-chart";
import { DailyHeatmap } from "@/components/achordion/daily-heatmap";
import { Skeleton } from "@/components/ui/skeleton";
import { profileMetadata } from "@/lib/profile-metadata";
import { ownerUsername } from "@/lib/owner-name";
import { getFormatter, getTranslations } from "next-intl/server";
import { getListenHistory } from "@/lib/listen-history";
import { makeLocalizer, peakHour } from "@/lib/overview-stats";
import { nowSeconds } from "@/lib/listen-aggregate";
import { displayTimeZone } from "@/lib/display-timezone";
import { fadingArtists, hourHistogram, listensBetween, statWindow } from "@/lib/stats-history";
import { CardNotice, OverviewCard } from "@/components/achordion/overview/overview-card";
import { HourClock } from "@/components/achordion/overview/hour-clock";
import { GenreBar } from "@/components/achordion/overview/genre-bar";
import { HistoryStatusNote } from "@/components/achordion/history-status";
import { FadingList, OriginsSection, RaceSection } from "@/components/achordion/stats/stats-sections";

interface PageParams {
  searchParams: Promise<{ range?: string }>;
}

export async function generateMetadata() {
  const t = await getTranslations("Tabs");
  return profileMetadata("stats", {}, t("stats"));
}

function parseRange(value: string | undefined): StatRange {
  // Default to "year" (last year) — gives a richer picture than
  // "month" for most listeners while staying recent enough that the
  // top items reflect current taste rather than a decade of history.
  return STAT_RANGES.includes(value as StatRange)
    ? (value as StatRange)
    : "year";
}

// Each section resolves a `StatResult` (never throws), then renders
// the data or a state explaining its absence: still computing on
// ListenBrainz's side, or an outage with a retry button.
async function ArtistsSection({ name, range }: { name: string; range: StatRange }) {
  const result = await getTopArtistsStat(name, range, 15);
  return <StatState result={result}>{(d) => <TopArtistsList artists={d.artists} />}</StatState>;
}

async function AlbumsSection({ name, range }: { name: string; range: StatRange }) {
  const result = await getTopReleaseGroupsStat(name, range, 12);
  return (
    <StatState result={result}>{(d) => <TopAlbumsGrid albums={d.release_groups} />}</StatState>
  );
}

async function TracksSection({ name, range }: { name: string; range: StatRange }) {
  const result = await getTopRecordingsStat(name, range, 15);
  return <StatState result={result}>{(d) => <TopTracksList tracks={d.recordings} />}</StatState>;
}

async function ActivitySection({ name, range }: { name: string; range: StatRange }) {
  const result = await getListeningActivityStat(name, range);
  return (
    <StatState result={result}>{(d) => <ListeningActivityChart buckets={d} />}</StatState>
  );
}

async function GenresSection({ name, range }: { name: string; range: StatRange }) {
  const result = await getGenreActivityStat(name, range);
  return <StatState result={result}>{(d) => <GenreBar entries={d} />}</StatState>;
}

async function HeatmapSection({ name, range }: { name: string; range: StatRange }) {
  const result = await getDailyActivityStat(name, range);
  return <StatState result={result}>{(d) => <DailyHeatmap data={d} />}</StatState>;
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

function GridSkeleton() {
  return (
    <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6">
      {Array.from({ length: 12 }).map((_, i) => (
        <div key={i} className="space-y-2">
          <Skeleton className="aspect-square w-full rounded-md" />
          <Skeleton className="h-3.5 w-3/4" />
          <Skeleton className="h-3 w-1/2" />
        </div>
      ))}
    </div>
  );
}

const SECTIONS = ["activity", "tops", "evolution", "habits", "tastes"] as const;

function Group({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  return (
    <section id={id} aria-labelledby={`${id}-heading`} className="scroll-mt-20 space-y-4">
      <h2 id={`${id}-heading`} className="text-muted-foreground text-xs font-medium tracking-wide uppercase">
        {title}
      </h2>
      {children}
    </section>
  );
}

export default async function StatsPage({ searchParams }: PageParams) {
  const name = ownerUsername();
  const { range: rangeParam } = await searchParams;
  const range = parseRange(rangeParam);
  const [t, format, { listens: history, status }] = await Promise.all([
    getTranslations("Stats"),
    getFormatter(),
    getListenHistory(),
  ]);

  // Hours and fading artists come from the cached history, in the
  // display time zone, over the same calendar window as the range.
  const tz = displayTimeZone();
  const now = nowSeconds();
  const window = statWindow(range, now, tz);
  const localize = makeLocalizer(tz);
  const inRange = listensBetween(history, window.start, window.end);
  const hours = hourHistogram(inRange, (ts) => localize(ts).h);
  const peak = peakHour(hours);
  const hourName = (h: number) =>
    format.dateTime(new Date(Date.UTC(2024, 0, 1, h)), { hour: "numeric", timeZone: "UTC" });
  const fading = fadingArtists(history, window);
  const hasHistory = history.length > 0;
  const historyNote = status.state !== "ready" ? <HistoryStatusNote status={status} className="mt-2" /> : null;

  return (
    <PageShell className="space-y-10 pt-8">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <StatRangePicker active={range} />
        <nav aria-label={t("sectionsLabel")} className="-mx-1 flex flex-wrap gap-1 text-sm">
          {SECTIONS.map((s) => (
            <a
              key={s}
              href={`#${s}`}
              className="text-muted-foreground hover:text-foreground hover:bg-muted rounded-md px-2 py-1 pointer-coarse:px-3 pointer-coarse:py-2"
            >
              {t(`sections.${s}`)}
            </a>
          ))}
        </nav>
      </div>

      <Group id="activity" title={t("sections.activity")}>
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
          <OverviewCard id="over-time" title={t("overTime")}>
            <Suspense key={`activity-${range}`} fallback={<Skeleton className="h-56 w-full rounded-xl" />}>
              <ActivitySection name={name} range={range} />
            </Suspense>
          </OverviewCard>
          <OverviewCard id="when" title={t("when.title")}>
            {hasHistory && inRange.length > 0 ? (
              <HourClock
                hours={hours}
                summary={
                  peak !== null
                    ? t("when.summary", { hour: hourName(peak), count: hours[peak], total: inRange.length })
                    : undefined
                }
              />
            ) : (
              <CardNotice>{hasHistory ? t("when.empty") : t("historyPending")}</CardNotice>
            )}
            {historyNote}
          </OverviewCard>
        </div>
      </Group>

      <Group id="tops" title={t("sections.tops")}>
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          <OverviewCard id="top-artists" title={t("topArtists")}>
            <Suspense key={`artists-${range}`} fallback={<ListSkeleton />}>
              <ArtistsSection name={name} range={range} />
            </Suspense>
          </OverviewCard>
          <OverviewCard id="top-tracks" title={t("topTracks")}>
            <Suspense key={`tracks-${range}`} fallback={<ListSkeleton />}>
              <TracksSection name={name} range={range} />
            </Suspense>
          </OverviewCard>
        </div>
        <OverviewCard id="top-albums" title={t("topAlbums")}>
          <Suspense key={`albums-${range}`} fallback={<GridSkeleton />}>
            <AlbumsSection name={name} range={range} />
          </Suspense>
        </OverviewCard>
      </Group>

      <Group id="evolution" title={t("sections.evolution")}>
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
          <OverviewCard id="race" title={t("race.title")} subtitle={t("race.subtitle")}>
            <Suspense key={`race-${range}`} fallback={<Skeleton className="h-64 w-full rounded-xl" />}>
              <RaceSection name={name} range={range} />
            </Suspense>
          </OverviewCard>
          <OverviewCard id="fading" title={t("fading.title")} subtitle={t("fading.subtitle")}>
            {hasHistory ? (
              <FadingList artists={fading} allTime={range === "all_time"} />
            ) : (
              <CardNotice>{t("historyPending")}</CardNotice>
            )}
            {historyNote}
          </OverviewCard>
        </div>
      </Group>

      <Group id="habits" title={t("sections.habits")}>
        <OverviewCard id="week-hours" title={t("heatmap")}>
          <Suspense key={`heatmap-${range}`} fallback={<Skeleton className="h-40 w-full rounded-xl" />}>
            <HeatmapSection name={name} range={range} />
          </Suspense>
        </OverviewCard>
      </Group>

      <Group id="tastes" title={t("sections.tastes")}>
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          <OverviewCard id="genres" title={t("genres")}>
            <Suspense key={`genres-${range}`} fallback={<Skeleton className="h-24 w-full rounded-xl" />}>
              <GenresSection name={name} range={range} />
            </Suspense>
          </OverviewCard>
          <OverviewCard id="origins" title={t("origins.title")}>
            <Suspense key={`origins-${range}`} fallback={<ListSkeleton rows={6} />}>
              <OriginsSection name={name} range={range} />
            </Suspense>
          </OverviewCard>
        </div>
      </Group>
    </PageShell>
  );
}
