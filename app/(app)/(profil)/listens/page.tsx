import Link from "next/link";
import { Suspense } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { getFormatter, getTranslations } from "next-intl/server";
import { getRecentListens } from "@/lib/clients/listenbrainz";
import { getListenHistory, withoutDeletedListens } from "@/lib/listen-history";
import { makeLocalizer } from "@/lib/overview-stats";
import { nowSeconds } from "@/lib/listen-aggregate";
import { displayTimeZone } from "@/lib/display-timezone";
import { ownerUsername } from "@/lib/owner-name";
import { listenBrainzErrorKey } from "@/lib/upstream-error";
import {
  artistOptions,
  filterListens,
  groupByDay,
  inPeriod,
  parsePeriod,
  splitSessions,
  storedToListen,
  type ListensPeriod,
  monthParam,
  parseMonth,
} from "@/lib/listens-query";
import { ScrobbleListWithActions } from "@/components/achordion/scrobble-list-with-actions";
import { PageShell } from "@/components/achordion/page-shell";
import { EmptyState } from "@/components/achordion/empty-state";
import { StatErrorNotice } from "@/components/achordion/stat-error-scope";
import { HistoryStatusNote } from "@/components/achordion/history-status";
import { SessionCard } from "@/components/achordion/listens/session-card";
import { ListensFilters } from "@/components/achordion/listens/listens-filters";
import { HistoryAsk } from "@/components/achordion/listens/history-ask";
import { Skeleton } from "@/components/ui/skeleton";
import { profileMetadata } from "@/lib/profile-metadata";

const PAGE_SIZE = 100;

interface PageParams {
  searchParams: Promise<{ period?: string; q?: string; artist?: string; page?: string; month?: string }>;
}

export async function generateMetadata() {
  const t = await getTranslations("Listens");
  return profileMetadata("listens", {}, t("title"));
}

/** History not cached yet: show the latest listens straight from ListenBrainz. */
async function RecentFallback({ name, timeZone }: { name: string; timeZone: string }) {
  let listens: Awaited<ReturnType<typeof getRecentListens>> | null = null;
  try {
    listens = await withoutDeletedListens(await getRecentListens(name, { count: PAGE_SIZE }));
  } catch (err) {
    // Same banner (reason, "See more", retry) as the other ListenBrainz cards.
    return <StatErrorNotice reason={listenBrainzErrorKey(err)} />;
  }
  return <ScrobbleListWithActions username={name} initialListens={listens} clockTimeZone={timeZone} />;
}

function ListSkeleton() {
  return (
    <ul className="border-border/60 divide-border/60 divide-y rounded-xl border px-4" aria-hidden>
      {Array.from({ length: 10 }).map((_, i) => (
        <li key={i} className="flex items-center gap-3 py-3">
          <Skeleton className="size-12 rounded-md" />
          <div className="flex-1 space-y-2">
            <Skeleton className="h-3.5 w-2/3" />
            <Skeleton className="h-3 w-1/2" />
          </div>
          <Skeleton className="h-3 w-10" />
        </li>
      ))}
    </ul>
  );
}

function pageHref(params: Record<string, string | undefined>, page: number) {
  const qs = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v) qs.set(k, v);
  if (page > 1) qs.set("page", String(page));
  const s = qs.toString();
  return `/listens${s ? `?${s}` : ""}`;
}

export default async function ListensPage({ searchParams }: PageParams) {
  const name = ownerUsername();
  const sp = await searchParams;
  const period: ListensPeriod = parsePeriod(sp.period);
  // `?month=YYYY-MM` (from a bar of the monthly chart) wins over the period.
  const month = parseMonth(sp.month);
  const q = (sp.q ?? "").slice(0, 100);
  const artist = (sp.artist ?? "").slice(0, 200);
  const requestedPage = Math.max(1, Math.floor(Number(sp.page) || 1));

  const [{ listens: history, status }, t, format] = await Promise.all([
    getListenHistory(),
    getTranslations("Listens"),
    getFormatter(),
  ]);
  const timeZone = displayTimeZone();
  const localize = makeLocalizer(timeZone);
  const now = nowSeconds();
  const today = localize(now);
  const yesterday = localize(now - 86_400);

  const hasHistory = history.length > 0;
  const filtered = filterListens(history, { period, month, q, artist }, now, localize);
  const pageCount = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const page = Math.min(requestedPage, pageCount);
  const pageListens = filtered.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);
  const days = groupByDay(pageListens, localize);
  const isFiltered = period !== "all" || q !== "" || artist !== "" || month !== null;

  const sessions = splitSessions(history, now - 7 * 86_400);
  const latest = sessions[0];
  const latestDay = latest ? localize(latest.start) : null;
  const latestIsToday =
    !!latestDay && latestDay.y === today.y && latestDay.m === today.m && latestDay.d === today.d;

  const dayLabel = (g: { y: number; m: number; d: number }) => {
    if (g.y === today.y && g.m === today.m && g.d === today.d) return t("today");
    if (g.y === yesterday.y && g.m === yesterday.m && g.d === yesterday.d) return t("yesterday");
    // Noon UTC of that calendar day: the same date in any display zone.
    return format.dateTime(new Date(Date.UTC(g.y, g.m - 1, g.d, 12)), {
      weekday: "long",
      day: "numeric",
      month: "long",
      ...(g.y !== today.y ? { year: "numeric" } : {}),
      timeZone: "UTC",
    });
  };

  const linkParams = {
    period: period === "all" || month ? undefined : period,
    month: month ? monthParam(month) : undefined,
    q: q || undefined,
    artist: artist || undefined,
  };
  const filterKey = `${period}|${month ? monthParam(month) : ""}|${q}|${artist}|${page}`;

  return (
    <PageShell className="space-y-6 pt-8">
      {latest && (
        <SessionCard
          session={latest}
          isToday={latestIsToday}
          weekCount={sessions.length}
          timeZone={timeZone}
        />
      )}

      <section aria-labelledby="history-title" className="space-y-4">
        <div>
          <h2 id="history-title" className="text-[15px] leading-5 font-semibold">
            {t("historyTitle")}
          </h2>
          <p className="text-muted-foreground mt-0.5 text-xs leading-4">
            {hasHistory
              ? isFiltered
                ? t("historyFound", { count: filtered.length })
                : t("historySubtitle", { count: history.length })
              : t("historyLive")}
          </p>
          {status.state !== "ready" && <HistoryStatusNote status={status} className="mt-1" />}
        </div>

        {hasHistory ? (
          <>
            <HistoryAsk />
            {month && (
              <p className="bg-primary/10 flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg px-3 py-2 text-sm">
                <span>
                  {t("monthFilter", {
                    month: format.dateTime(new Date(Date.UTC(month.y, month.m - 1, 15)), {
                      month: "long",
                      year: "numeric",
                      timeZone: "UTC",
                    }),
                  })}
                </span>
                <Link
                  href={pageHref({ q: q || undefined, artist: artist || undefined }, 1)}
                  prefetch={false}
                  className="text-primary font-medium underline-offset-4 hover:underline pointer-coarse:py-2"
                >
                  {t("monthClear")}
                </Link>
              </p>
            )}
            <ListensFilters
              key={`${q}|${artist}`}
              period={period}
              q={q}
              artist={artist}
              artists={artistOptions(inPeriod(history, period, now, localize))}
            />
            {days.length === 0 ? (
              <EmptyState title={t("noMatch")} description={t("noMatchHint")} />
            ) : (
              <div className="space-y-5">
                {days.map((g) => (
                  <section key={`${filterKey}|${g.key}`} aria-label={dayLabel(g)}>
                    <div className="mb-1.5 flex items-baseline justify-between gap-3 px-1">
                      <h3 className="text-sm font-semibold first-letter:uppercase">{dayLabel(g)}</h3>
                      <span className="text-muted-foreground text-xs tabular-nums">
                        {t("dayCount", { count: g.listens.length })}
                      </span>
                    </div>
                    <ScrobbleListWithActions
                      username={name}
                      initialListens={g.listens.map(storedToListen)}
                      clockTimeZone={timeZone}
                    />
                  </section>
                ))}
              </div>
            )}
            {pageCount > 1 && (
              <nav aria-label={t("pagination")} className="flex items-center justify-between gap-3 text-sm">
                {page > 1 ? (
                  <Link
                    href={pageHref(linkParams, page - 1)}
                    prefetch={false}
                    className="hover:bg-muted inline-flex min-h-11 items-center gap-1 rounded-lg px-3"
                  >
                    <ChevronLeft className="size-4" aria-hidden />
                    {t("newer")}
                  </Link>
                ) : (
                  <span />
                )}
                <span className="text-muted-foreground text-xs tabular-nums">
                  {t("pageOf", { page, total: pageCount })}
                </span>
                {page < pageCount ? (
                  <Link
                    href={pageHref(linkParams, page + 1)}
                    prefetch={false}
                    className="hover:bg-muted inline-flex min-h-11 items-center gap-1 rounded-lg px-3"
                  >
                    {t("older")}
                    <ChevronRight className="size-4" aria-hidden />
                  </Link>
                ) : (
                  <span />
                )}
              </nav>
            )}
          </>
        ) : (
          <Suspense fallback={<ListSkeleton />}>
            <RecentFallback name={name} timeZone={timeZone} />
          </Suspense>
        )}
      </section>
    </PageShell>
  );
}
