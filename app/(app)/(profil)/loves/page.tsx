import Link from "next/link";
import { profileMetadata } from "@/lib/profile-metadata";
import { Suspense } from "react";
import { loadAllLoves, type LovedTrack } from "@/lib/loves";
import { groupLovesByArtist, mostLovedArtists, parseShow } from "@/lib/loves-stats";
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
type LovesView = "recent" | "artist";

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
        <p className="text-muted-foreground truncate text-xs">
          <Link
            href={artistHref({
              mbid: t.artistMbid,
              name: t.artistName,
            })}
            prefetch={false}
            className="hover:text-foreground relative z-10 pointer-coarse:inline-block pointer-coarse:px-1 pointer-coarse:py-1"
          >
            {t.artistName}
          </Link>
          {t.releaseName && (
            <>
              <span className="mx-1.5 opacity-50">·</span>
              <Link
                href={releaseGroupHref({
                  mbid: t.releaseGroupMbid,
                  artist: t.artistName,
                  title: t.releaseName,
                })}
                prefetch={false}
                className="hover:text-foreground relative z-10 italic pointer-coarse:inline-block pointer-coarse:px-1 pointer-coarse:py-1"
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
    const tErrors = await getTranslations("Errors");
    return <StatErrorNotice body={tErrors(errorKey!)} />;
  }
  const { tracks, total } = loaded;
  if (tracks.length === 0) {
    return <EmptyState title={tr("emptyTitle")} description={tr("emptyDescription")} />;
  }
  const artists = mostLovedArtists(tracks, 10);
  const shown = tracks.slice(0, show);

  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_320px]">
      <div className="min-w-0 space-y-4">
        <FilterPills
          param="view"
          active={view}
          defaultValue="recent"
          clearParams={["show"]}
          ariaLabel={tr("viewLabel")}
          options={[
            { value: "recent", label: tr("viewRecent") },
            { value: "artist", label: tr("viewArtist") },
          ]}
        />
        {view === "recent" ? (
          <>
            <ol className="border-border/60 divide-border/60 divide-y rounded-xl border px-4">
              {shown.map((t, i) => (
                <LoveItem key={`${t.recordingMbid ?? t.trackName}-${i}`} t={t} />
              ))}
            </ol>
            <div className="flex items-center justify-between gap-3">
              <p className="text-muted-foreground text-xs tabular-nums">
                {tr("shownOf", { shown: format.number(shown.length), total: format.number(total) })}
              </p>
              {shown.length < tracks.length && (
                <Link
                  href={`/loves?show=${show + SHOW_STEP}`}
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
            {total > tracks.length && (
              <p className="text-muted-foreground text-xs">{tr("capped", { count: tracks.length })}</p>
            )}
          </div>
        )}
      </div>

      <aside className="min-w-0">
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
  );
}

function LovesSkeleton() {
  return (
    <ol className="border-border/60 divide-border/60 divide-y rounded-xl border px-4">
      {Array.from({ length: 8 }).map((_, i) => (
        <li key={i} className="flex items-center gap-3 py-3">
          <Skeleton className="size-10 shrink-0 rounded-md" />
          <div className="flex-1 space-y-1.5">
            <Skeleton className="h-4 w-2/3" />
            <Skeleton className="h-3 w-1/2" />
          </div>
          <Skeleton className="h-3 w-16" />
        </li>
      ))}
    </ol>
  );
}

export default async function LovesPage({ searchParams }: PageParams) {
  const name = ownerUsername();
  const t = await getTranslations("Loves");
  const sp = await searchParams;
  const view: LovesView = sp.view === "artist" ? "artist" : "recent";
  const show = parseShow(sp.show, SHOW_STEP, MAX_LOVES);
  return (
    <PageShell className="pt-8">
      <header className="mb-6">
        <h2 className="text-[15px] leading-5 font-semibold">{t("title")}</h2>
        <p className="text-muted-foreground mt-0.5 text-xs leading-4">{t("subtitleOrder")}</p>
      </header>
      <Suspense key={view} fallback={<LovesSkeleton />}>
        <LovesBody name={name} view={view} show={show} />
      </Suspense>
    </PageShell>
  );
}
