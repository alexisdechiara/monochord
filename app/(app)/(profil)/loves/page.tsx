import Link from "next/link";
import { Suspense } from "react";
import { loadLoves } from "@/lib/loves";
import { listenBrainzErrorKey } from "@/lib/upstream-error";
import { EmptyState } from "@/components/achordion/empty-state";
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

export async function generateMetadata() {
  const t = await getTranslations("Loves");
  return { title: t("title") };
}

async function LovesBody({ name }: { name: string }) {
  const [tr, format] = await Promise.all([getTranslations("Loves"), getFormatter()]);
  let loaded: Awaited<ReturnType<typeof loadLoves>>;
  try {
    loaded = await loadLoves(name);
  } catch (err) {
    const [tProfile, tErrors] = await Promise.all([
      getTranslations("Profile"),
      getTranslations("Errors"),
    ]);
    return (
      <EmptyState
        title={tProfile("listenBrainzDown")}
        description={tErrors(listenBrainzErrorKey(err))}
      />
    );
  }
  const { feedback, tracks, total } = loaded;
  if (feedback.length === 0) {
    return (
      <EmptyState
        title={tr("emptyTitle")}
        description={tr("emptyDescription")}
      />
    );
  }

  return (
    <>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <p className="text-muted-foreground text-xs">
          {tr("count", { count: total })}
        </p>
      </div>
      <ol className="border-border/60 divide-border/60 divide-y rounded-xl border px-4">
        {tracks.map((t, i) => {
          return (
            <li
              key={`${t.recordingMbid ?? t.trackName}-${i}`}
              className="group flex items-center gap-3 py-3"
            >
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
                    className="hover:underline"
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
                    className="hover:text-foreground"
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
                        className="italic hover:text-foreground"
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
              <TrackActionsMenuSlot
                track={{
                  recordingMbid: t.recordingMbid,
                  trackName: t.trackName,
                  artistName: t.artistName,
                  releaseMbid: t.releaseMbid,
                }}
              />
            </li>
          );
        })}
      </ol>
    </>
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

export default async function LovesPage() {
  const name = ownerUsername();
  const t = await getTranslations("Loves");
  return (
    <PageShell className="pt-8">
      <header className="mb-6">
        <h2 className="text-sm font-semibold tracking-wide uppercase">
          {t("title")}
        </h2>
        <p className="text-muted-foreground mt-1 text-sm">
          {t("subtitle", { name })}
        </p>
      </header>
      <Suspense fallback={<LovesSkeleton />}>
        <LovesBody name={name} />
      </Suspense>
    </PageShell>
  );
}
