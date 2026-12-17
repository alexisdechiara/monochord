import Link from "next/link";
import { Suspense, type ReactNode } from "react";
import { ArrowRight } from "lucide-react";
import { getFormatter, getTranslations } from "next-intl/server";
import { getRecentListens, type Listen } from "@/lib/clients/listenbrainz";
import { getListenHistory } from "@/lib/listen-history";
import { getGenreActivityStat } from "@/lib/lb-stats";
import { loadLoves } from "@/lib/loves";
import { overviewStats, makeLocalizer, type OverviewStats } from "@/lib/overview-stats";
import { nowSeconds } from "@/lib/listen-aggregate";
import { listeningRecords } from "@/lib/listening-records";
import { displayTimeZone } from "@/lib/display-timezone";
import { ownerUsername } from "@/lib/owner-name";
import { statFromError, statOk } from "@/lib/stat-result";
import { LiveScrobbleList } from "@/components/achordion/live-scrobble-list";
import { PageShell } from "@/components/achordion/page-shell";
import { StatState } from "@/components/achordion/stat-state";
import { HistoryStatusNote } from "@/components/achordion/history-status";
import { TopArtistsList } from "@/components/achordion/top-artists-list";
import { CardNotice, OverviewCard } from "@/components/achordion/overview/overview-card";
import { KpiRow } from "@/components/achordion/overview/kpi-row";
import { YearCalendar } from "@/components/achordion/overview/year-calendar";
import { MonthlyListensChart } from "@/components/achordion/lazy-charts";
import { HourClock } from "@/components/achordion/overview/hour-clock";
import { GenreBar } from "@/components/achordion/overview/genre-bar";
import { TopAlbumsBars } from "@/components/achordion/overview/top-albums-bars";
import { LatestLoves } from "@/components/achordion/overview/latest-loves";
import { RecordsGrid } from "@/components/achordion/overview/records-grid";
import { WorldMapCard } from "@/components/achordion/overview/world-map-card";
import { RecentReleasesCard } from "@/components/achordion/overview/recent-releases-card";
import { Skeleton } from "@/components/ui/skeleton";
import { BlockGrid } from "@/components/achordion/block-grid";
import { ConcertsCard } from "@/components/achordion/overview/concerts-card";
import { getConcertSettings } from "@/lib/concerts-server";
import { artistAnniversaries, onThisDay, rediscoveries } from "@/lib/listening-memories";
import { MemoriesBody } from "@/components/achordion/overview/memories-card";
import { RediscoverBody } from "@/components/achordion/overview/rediscover-card";
import { getPageLayout } from "@/lib/page-layout-server";
import { profileMetadata } from "@/lib/profile-metadata";
import { CardShareButton } from "@/components/achordion/share-button";

const RECENT_COUNT = 8;
const LOVES_COUNT = 8;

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

async function RecentListens({ name }: { name: string }) {
  const t = await getTranslations("Overview");
  // Ask for more than shown: duplicate submissions are filtered out.
  const result = await getRecentListens(name, { count: 20 }).then(
    (listens) => statOk(listens.slice(0, RECENT_COUNT), null, () => false),
    (err: unknown) => statFromError<Listen[]>(err),
  );
  return (
    <StatState result={result} showFreshness={false}>
      {(listens) => (
        <>
          <LiveScrobbleList username={name} initialListens={listens} limit={RECENT_COUNT} bare />
          {listens.length > 0 && <SeeAll href="/listens">{t("recentAll")}</SeeAll>}
        </>
      )}
    </StatState>
  );
}

async function LatestLovesCard({ name }: { name: string }) {
  const t = await getTranslations("Overview");
  const result = await loadLoves(name, LOVES_COUNT).then(
    (loves) => statOk(loves, null, () => false),
    (err: unknown) => statFromError<Awaited<ReturnType<typeof loadLoves>>>(err),
  );
  const total = result.status === "ok" ? result.data.total : null;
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
  const notice = <CardNotice>{t("historyEmptyCard")}</CardNotice>;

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

  const blocks: Record<string, ReactNode> = {
    // Only once the owner set a place (Admin › Instance); the island then
    // asks /api/concerts, which hides it from visitors unless made public.
    concerts: getConcertSettings() ? <ConcertsCard /> : null,
    kpis: empty ? null : <KpiRow stats={stats} currentMonth={{ year: local.y, month: local.m }} />,
    recent: (
      <OverviewCard
        id="recent"
        title={t("recentTitle")}
        subtitle={t("recentSubtitle")}
        share={<CardShareButton card="recent" name={t("recentTitle")} />}
      >
        <Suspense fallback={<ListSkeleton />}>
          <RecentListens name={ownerUsername()} />
        </Suspense>
      </OverviewCard>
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
    calendar: (
      <OverviewCard
        id="calendar"
        title={t("calendarTitle")}
        subtitle={
          empty
            ? undefined
            : [t("calendarSubtitle", { streak: cal.longestStreak, active: cal.activeDays }), biggest]
                .filter(Boolean)
                .join(" · ")
        }
      >
        {empty ? (
          notice
        ) : (
          <YearCalendar
            days={cal.days}
            summary={t("calendarSummary", { active: cal.activeDays, streak: cal.longestStreak })}
          />
        )}
      </OverviewCard>
    ),
    records: (
      <OverviewCard
        id="records"
        title={t("records.title")}
        subtitle={
          records
            ? [
                t("records.activeDays", { count: records.activeDays }),
                recordMonth
                  ? t("records.biggestMonth", { month: monthLabel(recordMonth.year, recordMonth.month), count: recordMonth.count })
                  : null,
              ]
                .filter(Boolean)
                .join(" · ")
            : undefined
        }
      >
        {records ? <RecordsGrid records={records} /> : notice}
      </OverviewCard>
    ),
    months: (
      <OverviewCard
        id="months"
        title={t("monthsTitle")}
        share={empty ? undefined : <CardShareButton card="months" name={t("monthsTitle")} />}
        subtitle={t("monthsSubtitle", {
          from: monthLabel(first.year, first.month),
          to: monthLabel(last.year, last.month),
        })}
      >
        {empty ? notice : <MonthlyListensChart months={stats.months} summary={monthsSummary} />}
      </OverviewCard>
    ),
    hours: (
      <OverviewCard id="hours" title={t("hoursTitle")} subtitle={t("hoursSubtitle")}>
        {empty ? notice : <HourClock hours={stats.hours} />}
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
    "top-artists": (
      <OverviewCard
        id="top-artists"
        title={t("topArtistsTitle")}
        subtitle={t("last12Months")}
        share={empty ? undefined : <CardShareButton card="top-artists" name={t("topArtistsTitle")} />}
      >
        {empty ? notice : <TopArtistsList artists={stats.topArtists} bare />}
      </OverviewCard>
    ),
    memories: (
      <OverviewCard id="memories" title={t("memories.title")} subtitle={t("memories.subtitle")}>
        {empty ? (
          notice
        ) : (
          <MemoriesBody
            days={onThisDay(listens, now, localize)}
            anniversaries={artistAnniversaries(listens, now, localize)}
          />
        )}
      </OverviewCard>
    ),
    rediscover: (
      <OverviewCard id="rediscover" title={t("rediscover.title")} subtitle={t("rediscover.subtitle")}>
        {empty ? notice : <RediscoverBody artists={rediscoveries(listens, now)} />}
      </OverviewCard>
    ),
    "top-albums": (
      <OverviewCard
        id="top-albums"
        title={t("topAlbumsTitle")}
        subtitle={t("last12Months")}
        share={empty ? undefined : <CardShareButton card="top-albums" name={t("topAlbumsTitle")} />}
      >
        {empty ? notice : <TopAlbumsBars albums={stats.topAlbums} />}
      </OverviewCard>
    ),
  };

  return (
    <>
      {status.state !== "ready" && <HistoryStatusNote status={status} />}
      <BlockGrid layout={getPageLayout("overview")} blocks={blocks} />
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
