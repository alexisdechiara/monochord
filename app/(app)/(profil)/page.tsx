import Link from "next/link";
import { Suspense, type ReactNode } from "react";
import { ArrowRight } from "lucide-react";
import { getFormatter, getTranslations } from "next-intl/server";
import { getRecentListens, type Listen } from "@/lib/clients/listenbrainz";
import { getListenHistory, withoutDeletedListens } from "@/lib/listen-history";
import { getGenreActivityStat } from "@/lib/lb-stats";
import { loadLoves } from "@/lib/loves";
import { overviewStats, makeLocalizer, peakHour, type OverviewStats } from "@/lib/overview-stats";
import { nowSeconds } from "@/lib/listen-aggregate";
import { listeningRecords } from "@/lib/listening-records";
import { displayTimeZone } from "@/lib/display-timezone";
import { ownerUsername } from "@/lib/owner-name";
import { hasStats, statFromError, statOk } from "@/lib/stat-result";
import { LiveScrobbleList } from "@/components/achordion/live-scrobble-list";
import { PageShell } from "@/components/achordion/page-shell";
import { StatState } from "@/components/achordion/stat-state";
import { HistoryStatusNote } from "@/components/achordion/history-status";
import { TopArtistsList } from "@/components/achordion/top-artists-list";
import { OverviewCard } from "@/components/achordion/overview/overview-card";
import { KpiRow } from "@/components/achordion/overview/kpi-row";
import { YearCalendar } from "@/components/achordion/overview/year-calendar";
import { MonthlyListensChart } from "@/components/achordion/lazy-charts";
import { HourClock } from "@/components/achordion/overview/hour-clock";
import { GenreBar } from "@/components/achordion/overview/genre-bar";
import { TopAlbumsBars } from "@/components/achordion/overview/top-albums-bars";
import { LatestLoves } from "@/components/achordion/overview/latest-loves";
import { RecordsGrid } from "@/components/achordion/overview/records-grid";
import { RelationsCard } from "@/components/achordion/overview/relations-card";
import { WorldMapCard } from "@/components/achordion/overview/world-map-card";
import { RecentReleasesCard } from "@/components/achordion/overview/recent-releases-card";
import { Skeleton } from "@/components/ui/skeleton";
import { BlockGrid } from "@/components/achordion/block-grid";
import { ConcertsCard } from "@/components/achordion/overview/concerts-card";
import { getConcertSettings } from "@/lib/concerts-server";
import { artistAnniversaries, monthDiscoveries, onThisDay, rediscoveries } from "@/lib/listening-memories";
import { MemoriesBody } from "@/components/achordion/overview/memories-card";
import { InsightCard } from "@/components/achordion/overview/insight-card";
import { dailyInsight } from "@/lib/daily-insight";
import { RediscoverBody } from "@/components/achordion/overview/rediscover-card";
import { NowProvider } from "@/components/achordion/overview/now-provider";
import { NowHero } from "@/components/achordion/overview/now-hero";
import { NowBefore } from "@/components/achordion/overview/now-before";
import { WeekCard } from "@/components/achordion/overview/week-card";
import { PartHeading } from "@/components/achordion/overview/part-heading";
import { Highlights } from "@/components/achordion/overview/highlights";
import { Portrait } from "@/components/achordion/overview/portrait";
import { storedToListen } from "@/lib/listens-query";
import { playFacts } from "@/lib/now-hero";
import { visibleBlocks } from "@/lib/page-layout";
import { getPageLayout } from "@/lib/page-layout-server";
import { profileMetadata } from "@/lib/profile-metadata";
import { CardShareButton } from "@/components/achordion/share-button";

const RECENT_COUNT = 8;
/** As many as the recent listens beside it, so both cards end together. */
const LOVES_COUNT = RECENT_COUNT;
const SHORT_TOP = 5;

function ListSkeleton({ rows = RECENT_COUNT }: { rows?: number }) {
  return (
    <ul className="space-y-3" aria-hidden>
      {Array.from({ length: rows }).map((_, i) => (
        <li key={i} className="flex items-center gap-3">
          <Skeleton className="size-10 rounded-md" />
          <div className="flex-1 space-y-1.5">
            <Skeleton className="h-3.5 w-2/3" />
            <Skeleton className="h-3 w-1/3" />
          </div>
        </li>
      ))}
    </ul>
  );
}

function SeeAll({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <Link
      href={href}
      className="text-muted-foreground hover:text-foreground mt-3 inline-flex min-h-11 items-center gap-1 self-start text-sm underline-offset-4 hover:underline"
    >
      {children}
      <ArrowRight className="size-3.5" aria-hidden />
    </Link>
  );
}

async function RecentListensCard({ name }: { name: string }) {
  const t = await getTranslations("Overview");
  // Ask for more than shown: duplicate submissions are filtered out.
  const result = await getRecentListens(name, { count: 20 }).then(withoutDeletedListens).then(
    (listens) => statOk(listens.slice(0, RECENT_COUNT), null, () => false),
    (err: unknown) => statFromError<Listen[]>(err),
  );
  // No listen at all: no card (an empty card says nothing).
  if (!hasStats(result) || (result.status === "ok" && result.data.length === 0)) return null;
  return (
    <OverviewCard
      id="recent"
      title={t("recentTitle")}
      subtitle={t("recentSubtitle")}
      share={<CardShareButton card="recent" name={t("recentTitle")} />}
    >
      <StatState result={result} showFreshness={false}>
        {(listens) => (
          <>
            <LiveScrobbleList username={name} initialListens={listens} limit={RECENT_COUNT} bare />
            <SeeAll href="/listens">{t("recentAll")}</SeeAll>
          </>
        )}
      </StatState>
    </OverviewCard>
  );
}

async function LatestLovesCard({ name }: { name: string }) {
  const t = await getTranslations("Overview");
  // Ask for more than shown: a love nobody can name is left out.
  const result = await loadLoves(name, LOVES_COUNT * 3).then(
    (loves) => statOk(loves, null, () => false),
    (err: unknown) => statFromError<Awaited<ReturnType<typeof loadLoves>>>(err),
  );
  const total = result.status === "ok" ? result.data.total : null;
  if (!hasStats(result) || total === 0) return null;
  return (
    <OverviewCard
      id="loves"
      title={t("lovesTitle")}
      subtitle={total !== null ? t("lovesSubtitle", { count: total }) : undefined}
    >
      <StatState result={result} showFreshness={false}>
        {({ tracks, total }) => (
          <>
            <LatestLoves tracks={tracks.slice(0, LOVES_COUNT)} />
            {total > 0 && <SeeAll href="/loves">{t("lovesAll", { count: total })}</SeeAll>}
          </>
        )}
      </StatState>
    </OverviewCard>
  );
}

async function GenresCard({ name }: { name: string }) {
  const t = await getTranslations("Overview");
  const result = await getGenreActivityStat(name, "this_year");
  if (!hasStats(result)) return null;
  return (
    <OverviewCard id="genres" title={t("genresTitle")} subtitle={t("genresSubtitle")}>
      <StatState result={result}>{(entries) => <GenreBar entries={entries} />}</StatState>
    </OverviewCard>
  );
}

/** Release groups the owner has listened to, to mark new releases already heard. */
function heardReleaseGroups(listens: readonly { releaseGroupMbid: string | null }[]): Set<string> {
  const out = new Set<string>();
  for (const l of listens) if (l.releaseGroupMbid) out.add(l.releaseGroupMbid);
  return out;
}

/** Everything computed from the cached history, in one pass. */
async function HistoryCards() {
  const [{ listens, status }, t, format] = await Promise.all([
    getListenHistory(),
    getTranslations("Overview"),
    getFormatter(),
  ]);
  const now = nowSeconds();
  const tz = displayTimeZone();
  const localize = makeLocalizer(tz);
  const local = localize(now);
  const stats: OverviewStats = overviewStats(listens, now, tz);
  const empty = status.state === "empty" || listens.length === 0;

  const monthLabel = (y: number, m: number) =>
    format.dateTime(new Date(Date.UTC(y, m - 1, 15)), { month: "long", year: "numeric", timeZone: "UTC" });
  const first = stats.months[0];
  const last = stats.months[stats.months.length - 1];
  const record = stats.recordMonth;
  const monthsSummary = t("monthsSummary", {
    from: monthLabel(first.year, first.month),
    to: monthLabel(last.year, last.month),
    values: stats.months.map((m) => format.number(m.count)).join(", "),
    record: record ? monthLabel(record.year, record.month) : "—",
    recordCount: record?.count ?? 0,
  });
  const cal = stats.calendar;
  const biggest = cal.biggestDay
    ? t("calendarBiggest", {
        // The rolling year crosses New Year: name the year when it isn't this one.
        date: format.dateTime(new Date(`${cal.biggestDay.date}T12:00:00Z`), {
          day: "numeric",
          month: "short",
          year: Number(cal.biggestDay.date.slice(0, 4)) === local.y ? undefined : "numeric",
          timeZone: "UTC",
        }),
        count: cal.biggestDay.count,
      })
    : null;

  const records = empty ? null : listeningRecords(listens, now, tz);
  const recordMonth = records?.biggestMonth;

  // Cards with nothing to show are left out (BlockGrid skips null).
  const memoryDays = empty ? [] : onThisDay(listens, now, localize);
  const anniversaries = empty ? [] : artistAnniversaries(listens, now, localize);
  const faded = empty ? [] : rediscoveries(listens, now);
  const discoveries = empty
    ? {}
    : monthDiscoveries(
        listens,
        stats.months.map((m) => `${m.year}-${String(m.month).padStart(2, "0")}`),
        localize,
      );

  const topArtist = stats.topArtists[0];
  const peak = stats.hours.some((n) => n > 0) ? peakHour(stats.hours) : null;
  const firstDay = memoryDays[0];
  const insight = empty
    ? null
    : dailyInsight({
        today: `${local.y}-${String(local.m).padStart(2, "0")}-${String(local.d).padStart(2, "0")}`,
        streak: records ? { current: records.current.days, longest: records.longest?.days ?? 0 } : undefined,
        week: stats.week,
        onThisDay: firstDay
          ? {
              yearsAgo: firstDay.yearsAgo,
              count: firstDay.count,
              artist: firstDay.artists[0]
                ? { name: firstDay.artists[0].artist_name, mbid: firstDay.artists[0].artist_mbid }
                : undefined,
            }
          : null,
        anniversary: anniversaries[0]
          ? {
              years: anniversaries[0].years,
              inDays: anniversaries[0].inDays,
              artist: { name: anniversaries[0].artist_name, mbid: anniversaries[0].artist_mbid },
            }
          : null,
        rediscover: faded[0]
          ? {
              artist: { name: faded[0].artist_name, mbid: faded[0].artist_mbid },
              lastTs: faded[0].lastTs,
              count: faded[0].listen_count,
            }
          : null,
        topArtist: topArtist
          ? {
              artist: { name: topArtist.artist_name, mbid: topArtist.artist_mbid },
              count: topArtist.listen_count,
              total: stats.listenCount,
            }
          : null,
        peakHour: peak,
      });

  const layout = getPageLayout("overview");
  const shown = new Set(visibleBlocks(layout).map((b) => b.id));
  const name = ownerUsername();
  const oldest = listens[listens.length - 1];

  const blocks: Record<string, ReactNode> = {
    now: empty ? null : (
      <NowHero topArtist={topArtist ? { name: topArtist.artist_name, mbid: topArtist.artist_mbid ?? null } : null} />
    ),
    week: empty ? null : <WeekCard week={stats.week} today={local} />,
    before: empty ? null : <NowBefore />,
    portrait: <Portrait name={name} listens={listens} complete={status.complete} disc={!shown.has("now")} />,
    year: empty ? null : (
      <PartHeading id="year" title={t("yearTitle")}>
        {t("yearFigures", {
          listens: stats.listenCount,
          hours: Math.round(stats.listeningMs / 3_600_000),
          artists: stats.distinctArtists,
        })}
      </PartHeading>
    ),
    "all-time": empty ? null : (
      <PartHeading id="all-time" title={t("allTimeTitle")}>
        {t("allTimeFigures", {
          count: listens.length,
          date: format.dateTime(new Date(oldest.ts * 1000), { month: "long", year: "numeric", timeZone: tz }),
        })}
      </PartHeading>
    ),
    highlights: records ? <Highlights records={records} memory={memoryDays[0]} /> : null,
    insight: insight ? <InsightCard insight={insight} /> : null,
    // Only once the owner set a place (Admin › Instance); the island then
    // asks /api/concerts, which hides it from visitors unless made public.
    concerts: getConcertSettings() ? <ConcertsCard /> : null,
    kpis: empty ? null : <KpiRow stats={stats} currentMonth={{ year: local.y, month: local.m }} />,
    recent: (
      <Suspense
        fallback={
          <OverviewCard id="recent" title={t("recentTitle")} subtitle={t("recentSubtitle")}>
            <ListSkeleton />
          </OverviewCard>
        }
      >
        <RecentListensCard name={ownerUsername()} />
      </Suspense>
    ),
    loves: (
      <Suspense
        fallback={
          <OverviewCard id="loves" title={t("lovesTitle")}>
            <ListSkeleton rows={LOVES_COUNT} />
          </OverviewCard>
        }
      >
        <LatestLovesCard name={ownerUsername()} />
      </Suspense>
    ),
    calendar: empty ? null : (
      <OverviewCard
        id="calendar"
        title={t("calendarTitle")}
        subtitle={[t("calendarSubtitle", { streak: cal.longestStreak, active: cal.activeDays }), biggest]
          .filter(Boolean)
          .join(" · ")}
      >
        <YearCalendar
          days={cal.days}
          summary={t("calendarSummary", { active: cal.activeDays, streak: cal.longestStreak })}
        />
      </OverviewCard>
    ),
    records: records ? (
      <OverviewCard
        id="records"
        title={t("records.title")}
        subtitle={[
          t("records.activeDays", { count: records.activeDays }),
          recordMonth
            ? t("records.biggestMonth", { month: monthLabel(recordMonth.year, recordMonth.month), count: recordMonth.count })
            : null,
        ]
          .filter(Boolean)
          .join(" · ")}
      >
        <RecordsGrid records={records} />
      </OverviewCard>
    ) : null,
    months: empty ? null : (
      <OverviewCard
        id="months"
        title={t("monthsTitle")}
        share={<CardShareButton card="months" name={t("monthsTitle")} />}
        subtitle={t("monthsSubtitle", {
          from: monthLabel(first.year, first.month),
          to: monthLabel(last.year, last.month),
        })}
      >
        <MonthlyListensChart months={stats.months} summary={monthsSummary} discoveries={discoveries} />
      </OverviewCard>
    ),
    hours: empty ? null : (
      <OverviewCard id="hours" title={t("hoursTitle")} subtitle={t("hoursSubtitle")}>
        <HourClock hours={stats.hours} />
      </OverviewCard>
    ),
    genres: (
      <Suspense
        fallback={
          <OverviewCard id="genres" title={t("genresTitle")} subtitle={t("genresSubtitle")}>
            <Skeleton className="h-24 w-full" />
          </OverviewCard>
        }
      >
        <GenresCard name={ownerUsername()} />
      </Suspense>
    ),
    releases: (
      <Suspense
        fallback={
          <OverviewCard id="releases" title={t("releases.title")} subtitle={t("releases.subtitle")}>
            <Skeleton className="h-48 w-full" />
          </OverviewCard>
        }
      >
        <RecentReleasesCard heard={heardReleaseGroups(listens)} />
      </Suspense>
    ),
    "world-map": (
      <Suspense
        fallback={
          <OverviewCard id="world-map" title={t("map.title")} subtitle={t("map.subtitle")}>
            <Skeleton className="aspect-[960/422] w-full" />
          </OverviewCard>
        }
      >
        <WorldMapCard name={ownerUsername()} />
      </Suspense>
    ),
    relations: (
      <Suspense fallback={null}>
        <RelationsCard />
      </Suspense>
    ),
    "top-artists": stats.topArtists.length === 0 ? null : (
      <OverviewCard
        id="top-artists"
        title={t("topArtistsTitle")}
        subtitle={t("last12Months")}
        share={<CardShareButton card="top-artists" name={t("topArtistsTitle")} />}
      >
        {/* As many as the albums when they are shown too; else a short top, level with the genres. */}
        <TopArtistsList artists={shown.has("top-albums") ? stats.topArtists : stats.topArtists.slice(0, SHORT_TOP)} bare />
      </OverviewCard>
    ),
    memories:
      memoryDays.length === 0 && anniversaries.length === 0 ? null : (
        <OverviewCard id="memories" title={t("memories.title")} subtitle={t("memories.subtitle")}>
          <MemoriesBody days={memoryDays} anniversaries={anniversaries} />
        </OverviewCard>
      ),
    rediscover: faded.length === 0 ? null : (
      <OverviewCard id="rediscover" title={t("rediscover.title")} subtitle={t("rediscover.subtitle")}>
        <RediscoverBody artists={faded} />
      </OverviewCard>
    ),
    "top-albums": stats.topAlbums.length === 0 ? null : (
      <OverviewCard
        id="top-albums"
        title={t("topAlbumsTitle")}
        subtitle={t("last12Months")}
        share={<CardShareButton card="top-albums" name={t("topAlbumsTitle")} />}
      >
        <TopAlbumsBars albums={stats.topAlbums} />
      </OverviewCard>
    ),
  };

  return (
    <>
      {status.state !== "ready" && <HistoryStatusNote status={status} />}
      {shown.has("now") || shown.has("before") ? (
        <NowProvider
          username={name}
          initialListens={listens.slice(0, 10).map(storedToListen)}
          // A count is only true once the whole history is on disk.
          facts={status.complete ? playFacts(listens) : []}
        >
          <BlockGrid layout={layout} blocks={blocks} />
        </NowProvider>
      ) : (
        <BlockGrid layout={layout} blocks={blocks} />
      )}
    </>
  );
}

export async function generateMetadata({
  searchParams,
}: {
  searchParams: Promise<{ card?: string | string[]; period?: string | string[] }>;
}) {
  return profileMetadata("overview", await searchParams);
}

export default function OverviewPage() {
  return (
    <PageShell className="flex flex-col gap-(--page-gap) pt-8">
      <HistoryCards />
    </PageShell>
  );
}
