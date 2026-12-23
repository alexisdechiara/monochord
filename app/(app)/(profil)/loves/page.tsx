import Link from "next/link";
import { profileMetadata } from "@/lib/profile-metadata";
import { Suspense } from "react";
import { loadAllLoves, type LovedTrack } from "@/lib/loves";
import {
  forgottenLoves,
  groupLovesByArtist,
  groupLovesByYear,
  mostLovedArtists,
  parseShow,
} from "@/lib/loves-stats";
import { displayTimeZone } from "@/lib/display-timezone";
import { getListenHistory } from "@/lib/listen-history";
import { nowSeconds } from "@/lib/listen-aggregate";
import { ForgottenLoves, LoveCovers } from "@/components/achordion/loves/love-covers";
import { FilterPills } from "@/components/achordion/filter-pills";
import { OverviewCard } from "@/components/achordion/overview/overview-card";
import { useFormatter } from "next-intl";
import { listenBrainzErrorKey } from "@/lib/upstream-error";
import { EmptyState } from "@/components/achordion/empty-state";
import { StatErrorNotice } from "@/components/achordion/stat-error-scope";
import { CachedArtistAvatar } from "@/components/achordion/cached-artist-avatar";
import { CoverArt } from "@/components/achordion/cover-art";
import { PageShell } from "@/components/achordion/page-shell";
import { TrackActionsMenuSlot } from "@/components/achordion/track-actions-menu-slot";
import {
  artistHref,
  recordingHref,
  releaseGroupHref,
} from "@/lib/entity-links";
import { Skeleton } from "@/components/ui/skeleton";
import { ownerUsername } from "@/lib/owner-name";
import { getFormatter, getTranslations } from "next-intl/server";

const MAX_LOVES = 480;
const SHOW_STEP = 24;
type LovesView = "covers" | "list" | "artist";

interface PageParams {
  searchParams: Promise<{ view?: string; show?: string }>;
}

export async function generateMetadata() {
  const t = await getTranslations("Loves");
  return profileMetadata("loves", {}, t("title"));
}

function LoveItem({ t }: { t: LovedTrack }) {
  const format = useFormatter();
  return (
    <li className="group hover:bg-muted/40 relative flex items-center gap-3 py-3">
      <div className="relative shrink-0 overflow-hidden rounded-md">
        <CoverArt
          src={t.cover}
          alt={t.releaseName ?? t.trackName}
          size={40}
          fallbackArtist={t.artistName}
          fallbackAlbum={t.releaseName ?? undefined}
          fallbackTrack={t.releaseName ? undefined : t.trackName}
        />
      </div>
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-medium">
          <Link
            href={recordingHref({
              mbid: t.recordingMbid,
              artist: t.artistName,
              title: t.trackName,
            })}
            prefetch={false}
            className="after:absolute after:inset-0 hover:underline"
          >
            {t.trackName}
          </Link>
        </p>
        <p className="text-muted-foreground flex min-w-0 items-baseline text-xs">
          <Link
            href={artistHref({
              mbid: t.artistMbid,
              name: t.artistName,
            })}
            prefetch={false}
            className="hover:text-foreground relative z-10 max-w-[65%] shrink-0 truncate pointer-coarse:py-1 pointer-coarse:pr-1 only:max-w-full"
          >
            {t.artistName}
          </Link>
          {t.releaseName && (
            <>
              <span className="mx-1.5 shrink-0 opacity-50">·</span>
              <Link
                href={releaseGroupHref({
                  mbid: t.releaseGroupMbid,
                  artist: t.artistName,
                  title: t.releaseName,
                })}
                prefetch={false}
                className="hover:text-foreground relative z-10 min-w-0 truncate italic pointer-coarse:py-1"
              >
                {t.releaseName}
              </Link>
            </>
          )}
        </p>
      </div>
      <time
        dateTime={new Date(t.lovedAt * 1000).toISOString()}
        className="text-muted-foreground/70 shrink-0 tabular-nums text-xs"
        title={format.dateTime(new Date(t.lovedAt * 1000), { dateStyle: "full", timeStyle: "short" })}
      >
        {format.dateTime(new Date(t.lovedAt * 1000), { year: "numeric", month: "short", day: "numeric" })}
      </time>
      <div className="relative z-10 shrink-0">
      <TrackActionsMenuSlot
        track={{
          recordingMbid: t.recordingMbid,
          recordingMsid: t.recordingMsid,
          trackName: t.trackName,
          artistName: t.artistName,
          releaseMbid: t.releaseMbid,
        }}
      />
      </div>
    </li>
  );
}

async function LovesBody({ name, view, show }: { name: string; view: LovesView; show: number }) {
  const [tr, format] = await Promise.all([getTranslations("Loves"), getFormatter()]);
  let loaded: Awaited<ReturnType<typeof loadAllLoves>> | null = null;
  let errorKey: ReturnType<typeof listenBrainzErrorKey> | null = null;
  try {
    loaded = await loadAllLoves(name, MAX_LOVES);
  } catch (err) {
    errorKey = listenBrainzErrorKey(err);
  }
  if (!loaded) {
    // Same banner as every other ListenBrainz card of the profile.
    return <StatErrorNotice reason={errorKey!} />;
  }
  const { tracks, total } = loaded;
  if (tracks.length === 0) {
    return <EmptyState title={tr("emptyTitle")} description={tr("emptyDescription")} />;
  }
  const tz = displayTimeZone();
  const artists = mostLovedArtists(tracks, 10);
  const leaders = artists.slice(0, 3).filter((a) => a.count > 1);
  const shown = tracks.slice(0, show);
  const forgotten =
    view === "covers" ? forgottenLoves(tracks, (await getListenHistory()).listens, nowSeconds()) : [];
  const capped = total > tracks.length && (
    <p className="text-muted-foreground text-xs">{tr("capped", { count: tracks.length })}</p>
  );

  const header = (
    <header className="flex flex-wrap items-end justify-between gap-x-6 gap-y-4">
      <div className="min-w-0">
        <h2 className="text-2xl font-semibold tracking-tight sm:text-3xl">{tr("total", { count: total })}</h2>
        {leaders.length > 0 && (
          <p className="text-muted-foreground mt-1 text-sm">
            {tr("mostly", { artists: format.list(leaders.map((a) => `${a.name} (${a.count})`)) })}
          </p>
        )}
      </div>
      <FilterPills
        param="view"
        active={view}
        defaultValue="covers"
        clearParams={["show"]}
        ariaLabel={tr("viewLabel")}
        options={[
          { value: "covers", label: tr("viewCovers") },
          { value: "list", label: tr("viewList") },
          { value: "artist", label: tr("viewArtist") },
        ]}
      />
    </header>
  );

  if (view === "covers") {
    return (
      <div className="space-y-10">
        {header}
        {forgotten.length > 0 && <ForgottenLoves items={forgotten} />}
        {groupLovesByYear(tracks, tz).map((g) => (
          <LoveCovers key={g.year} year={g.year} loves={g.rows} />
        ))}
        {capped}
      </div>
    );
  }

  return (
    <div className="space-y-8">
      {header}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_320px]">
        <div className="min-w-0 space-y-4">
          {view === "list" ? (
            <>
              {groupLovesByYear(shown, tz).map((g) => (
                <section key={g.year} aria-label={String(g.year)}>
                  <h3 className="mb-1.5 px-1 text-sm font-semibold">{g.year}</h3>
                  <ol className="border-border/60 divide-border/60 divide-y rounded-xl border px-4">
                    {g.rows.map((t, i) => (
                      <LoveItem key={`${t.recordingMbid ?? t.trackName}-${i}`} t={t} />
                    ))}
                  </ol>
                </section>
              ))}
              <div className="flex items-center justify-between gap-3">
                <p className="text-muted-foreground text-xs tabular-nums">
                  {tr("shownOf", { shown: format.number(shown.length), total: format.number(total) })}
                </p>
                {shown.length < tracks.length && (
                  <Link
                    href={`/loves?view=list&show=${show + SHOW_STEP}`}
                    prefetch={false}
                    scroll={false}
                    className="border-border/60 hover:bg-muted inline-flex min-h-11 items-center rounded-lg border px-4 text-sm"
                  >
                    {tr("loadMore")}
                  </Link>
                )}
              </div>
            </>
          ) : (
            <div className="space-y-5">
              {groupLovesByArtist(tracks).map((g) => (
                <section key={g.mbid ?? g.name} aria-label={g.name}>
                  <div className="mb-1.5 flex items-baseline justify-between gap-3 px-1">
                    <h3 className="truncate text-sm font-semibold">
                      <Link href={artistHref({ mbid: g.mbid, name: g.name })} prefetch={false} className="hover:underline">
                        {g.name}
                      </Link>
                    </h3>
                    <span className="text-muted-foreground shrink-0 text-xs tabular-nums">
                      {tr("count", { count: g.rows.length })}
                    </span>
                  </div>
                  <ol className="border-border/60 divide-border/60 divide-y rounded-xl border px-4">
                    {g.rows.map((t, i) => (
                      <LoveItem key={`${t.recordingMbid ?? t.trackName}-${i}`} t={t} />
                    ))}
                  </ol>
                </section>
              ))}
              {capped}
            </div>
          )}
        </div>

        <aside className="min-w-0 lg:sticky lg:top-20 lg:self-start">
          <OverviewCard id="loved-artists" title={tr("topArtists")} subtitle={
              total > tracks.length
                ? tr("topArtistsOfLatest", { count: tracks.length })
                : tr("topArtistsOf", { count: tracks.length })
            }>
            <ol className="space-y-2.5">
              {artists.map((a) => (
                <li key={a.mbid ?? a.name} className="flex min-w-0 items-center gap-3">
                  <CachedArtistAvatar mbid={a.mbid} name={a.name} className="size-8 shrink-0" width={64} />
                  <Link
                    href={artistHref({ mbid: a.mbid, name: a.name })}
                    prefetch={false}
                    className="min-w-0 flex-1 truncate text-sm font-medium hover:underline"
                  >
                    {a.name}
                  </Link>
                  <span className="text-muted-foreground shrink-0 text-xs tabular-nums">
                    {tr("artistShare", {
                      count: a.count,
                      pct: format.number(a.share, { style: "percent", maximumFractionDigits: 0 }),
                    })}
                  </span>
                </li>
              ))}
            </ol>
          </OverviewCard>
        </aside>
      </div>
    </div>
  );
}

function LovesSkeleton() {
  return (
    <div className="space-y-10">
      <div className="space-y-2">
        <Skeleton className="h-8 w-52" />
        <Skeleton className="h-4 w-72 max-w-full" />
      </div>
      <div className="grid grid-cols-3 gap-x-4 gap-y-6 sm:grid-cols-4 lg:grid-cols-6">
        {Array.from({ length: 12 }).map((_, i) => (
          <Skeleton key={i} className="aspect-square w-full rounded-md" />
        ))}
      </div>
    </div>
  );
}

export default async function LovesPage({ searchParams }: PageParams) {
  const name = ownerUsername();
  const sp = await searchParams;
  // "recent" was the list's name in older links.
  const view: LovesView =
    sp.view === "artist" ? "artist" : sp.view === "list" || sp.view === "recent" ? "list" : "covers";
  const show = parseShow(sp.show, SHOW_STEP, MAX_LOVES);
  return (
    <PageShell className="pt-8">
      <Suspense key={view} fallback={<LovesSkeleton />}>
        <LovesBody name={name} view={view} show={show} />
      </Suspense>
    </PageShell>
  );
}
