import Link from "next/link";
import { Suspense } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { useTranslations } from "next-intl";
import { getFormatter, getTranslations } from "next-intl/server";
import { getRecentListens } from "@/lib/clients/listenbrainz";
import { getListenHistory, withoutDeletedListens } from "@/lib/listen-history";
import { dayBlocks, journalDays, journalMonths, pageDays } from "@/lib/listen-journal";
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
  LISTENS_VIEWS,
  parsePeriod,
  storedToListen,
  type ListensPeriod,
  type ListensView,
  monthParam,
  parseMonth,
} from "@/lib/listens-query";
import { ScrobbleListWithActions } from "@/components/achordion/scrobble-list-with-actions";
import { FilterPills } from "@/components/achordion/filter-pills";
import { PageShell } from "@/components/achordion/page-shell";
import { EmptyState } from "@/components/achordion/empty-state";
import { StatErrorNotice } from "@/components/achordion/stat-error-scope";
import { HistoryStatusNote } from "@/components/achordion/history-status";
import { JournalSession } from "@/components/achordion/listens/journal-session";
import { MonthRail } from "@/components/achordion/listens/month-rail";
import { useSpan } from "@/components/achordion/listens/use-span";
import { ListensFilters } from "@/components/achordion/listens/listens-filters";
import { HistoryAsk } from "@/components/achordion/listens/history-ask";
import { Skeleton } from "@/components/ui/skeleton";
import { profileMetadata } from "@/lib/profile-metadata";

/** Listens per page; by session, the day that reaches it ends the page. */
const PAGE_SIZE = 100;

interface PageParams {
  searchParams: Promise<{ period?: string; q?: string; artist?: string; page?: string; month?: string; view?: string }>;
}

export async function generateMetadata() {
  const t = await getTranslations("Listens");
  return profileMetadata("listens", {}, t("title"));
}

/** "Today · 26 listens, 1 h 48" above a day's sessions. */
function DayHeading({ label, count, seconds }: { label: string; count: number; seconds: number }) {
  const t = useTranslations("Listens");
  const span = useSpan();
  return (
    <div className="mb-2 flex flex-wrap items-baseline gap-x-2">
      <h3 className="text-base font-semibold first-letter:uppercase">{label}</h3>
      <span className="text-muted-foreground text-sm tabular-nums">
        {t("dayTotal", { count, duration: span(seconds) })}
      </span>
    </div>
  );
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
  // Search results are scattered listens: cutting them into sessions
  // would show false ones, so they are always a plain list.
  const searching = q !== "" || artist !== "";
  const view: ListensView = searching || sp.view === "list" ? "list" : "sessions";
  // The month column counts what the text and artist filters leave.
  const anyMonth = searching ? filterListens(history, { period: "all", q, artist }, now, localize) : history;
  const years = journalMonths(anyMonth, localize);
  const filtered = filterListens(anyMonth, { period, month }, now, localize);
  const sessionPages = view === "sessions" ? pageDays(journalDays(filtered, localize), PAGE_SIZE) : [];
  const pageCount = Math.max(
    1,
    view === "sessions" ? sessionPages.length : Math.ceil(filtered.length / PAGE_SIZE),
  );
  const page = Math.min(requestedPage, pageCount);
  const sessionDays = sessionPages[page - 1] ?? [];
  const listDays =
    view === "list"
      ? groupByDay(filtered.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE), localize)
      : [];
  const isFiltered = period !== "all" || searching || month !== null;
  const firstDay = sessionDays[0] ?? listDays[0];

  const dayKind = (g: { y: number; m: number; d: number }) => {
    if (g.y === today.y && g.m === today.m && g.d === today.d) return "today";
    if (g.y === yesterday.y && g.m === yesterday.m && g.d === yesterday.d) return "yesterday";
    return "other";
  };
  const dayLabel = (g: { y: number; m: number; d: number }) => {
    const kind = dayKind(g);
    if (kind !== "other") return t(kind);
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
    view: sp.view === "list" ? "list" : undefined,
  };
  const monthName = (m: { y: number; m: number }) =>
    format.dateTime(new Date(Date.UTC(m.y, m.m - 1, 15)), {
      month: "long",
      year: "numeric",
      timeZone: "UTC",
    });
  const months = years.flatMap((y) => y.months);
  const filterKey = `${period}|${month ? monthParam(month) : ""}|${q}|${artist}|${page}`;

  return (
    <PageShell className="space-y-6 pt-8">
      <section aria-labelledby="history-title" className="space-y-4">
        <div className="flex items-start justify-between gap-4">
          <div className="min-w-0">
            <h2 id="history-title" className="text-2xl font-semibold tracking-tight">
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
          {hasHistory && !searching && (
            <FilterPills
              param="view"
              active={view}
              defaultValue="sessions"
              clearParams={["page"]}
              ariaLabel={t("filters.viewLabel")}
              options={LISTENS_VIEWS.map((value) => ({ value, label: t(`filters.view.${value}`) }))}
              className="shrink-0"
            />
          )}
        </div>

        {hasHistory ? (
          <>
            <HistoryAsk />
            <div className="grid grid-cols-1 gap-8 lg:grid-cols-[minmax(0,1fr)_17rem]">
              <div className="min-w-0 space-y-4">
                <ListensFilters
                  key={`${q}|${artist}`}
                  q={q}
                  artist={artist}
                  artists={artistOptions(inPeriod(history, period, now, localize))}
                  month={month ? monthParam(month) : ""}
                  months={months.map((m) => ({ value: monthParam(m), label: monthName(m) }))}
                />
                {(month || period !== "all") && (
                  <p className="bg-primary/10 flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg px-3 py-2 text-sm">
                    <span>
                      {month
                        ? t("monthFilter", { month: monthName(month) })
                        : t("periodFilter", { period: t(`filters.period.${period}`) })}
                    </span>
                    <Link
                      href={pageHref({ ...linkParams, period: undefined, month: undefined }, 1)}
                      prefetch={false}
                      className="text-primary font-medium underline-offset-4 hover:underline pointer-coarse:py-2"
                    >
                      {t("monthClear")}
                    </Link>
                  </p>
                )}
                {filtered.length === 0 && (
                  <EmptyState title={t("noMatch")} description={t("noMatchHint")} />
                )}
                {sessionDays.map((day) => (
                  <section key={`${filterKey}|${day.key}`} aria-label={dayLabel(day)} className="pt-2">
                    <DayHeading label={dayLabel(day)} count={day.listenCount} seconds={day.seconds} />
                    <div className="space-y-4">
                      {dayBlocks(day.sessions).map((block) =>
                        block.kind === "session" ? (
                          <JournalSession
                            key={block.session.start}
                            session={block.session}
                            day={dayKind(day)}
                            username={name}
                            timeZone={timeZone}
                          />
                        ) : (
                          <ScrobbleListWithActions
                            key={`${block.listens[0].ts}-${block.listens.length}`}
                            username={name}
                            initialListens={block.listens.map(storedToListen)}
                            clockTimeZone={timeZone}
                          />
                        ),
                      )}
                    </div>
                  </section>
                ))}
                {listDays.map((g) => (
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
              </div>
              <aside className="hidden lg:sticky lg:top-20 lg:block lg:max-h-[calc(100dvh-6rem)] lg:self-start lg:overflow-y-auto">
                <MonthRail
                  years={years}
                  current={month ?? firstDay ?? null}
                  selected={month !== null}
                  hrefs={Object.fromEntries(
                    months.map((m) => [
                      monthParam(m),
                      pageHref({ ...linkParams, period: undefined, month: monthParam(m) }, 1),
                    ]),
                  )}
                />
              </aside>
            </div>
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
