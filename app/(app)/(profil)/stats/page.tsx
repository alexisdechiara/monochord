import { Suspense } from "react";
import { STAT_RANGES, type StatRange } from "@/lib/types/stat-range";
import {
  getDailyActivityStat,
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
import { ownerUsername } from "@/lib/owner-name";
import { getTranslations } from "next-intl/server";

interface PageParams {
  searchParams: Promise<{ range?: string }>;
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
  const result = await getTopArtistsStat(name, range, 25);
  return <StatState result={result}>{(d) => <TopArtistsList artists={d.artists} />}</StatState>;
}

async function AlbumsSection({ name, range }: { name: string; range: StatRange }) {
  const result = await getTopReleaseGroupsStat(name, range, 24);
  return (
    <StatState result={result}>{(d) => <TopAlbumsGrid albums={d.release_groups} />}</StatState>
  );
}

async function TracksSection({ name, range }: { name: string; range: StatRange }) {
  const result = await getTopRecordingsStat(name, range, 25);
  return <StatState result={result}>{(d) => <TopTracksList tracks={d.recordings} />}</StatState>;
}

async function ActivitySection({ name, range }: { name: string; range: StatRange }) {
  const result = await getListeningActivityStat(name, range);
  return (
    <StatState result={result}>{(d) => <ListeningActivityChart buckets={d} />}</StatState>
  );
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

export default async function StatsPage({ searchParams }: PageParams) {
  const name = ownerUsername();
  const t = await getTranslations("Stats");
  const { range: rangeParam } = await searchParams;
  const range = parseRange(rangeParam);

  return (
    <PageShell className="pt-8">
      {/* Range picker stands alone at the top-left — the previous
          "Top items" h2 was redundant once each section header
          carries "Top" itself ("Top Artists", "Top Albums", "Top
          Tracks"). */}
      <div className="mb-8 flex flex-wrap items-center gap-4">
        <StatRangePicker active={range} />
      </div>

      <div className="grid grid-cols-1 gap-10 lg:grid-cols-[minmax(0,1fr)_320px]">
        <div className="min-w-0 space-y-12">
          <section>
            <h3 className="mb-3 text-xs tracking-wide uppercase text-muted-foreground">
              {t("topArtists")}
            </h3>
            <Suspense key={`artists-${range}`} fallback={<ListSkeleton />}>
              <ArtistsSection name={name} range={range} />
            </Suspense>
          </section>

          <section>
            <h3 className="mb-3 text-xs tracking-wide uppercase text-muted-foreground">
              {t("topAlbums")}
            </h3>
            <Suspense key={`albums-${range}`} fallback={<GridSkeleton />}>
              <AlbumsSection name={name} range={range} />
            </Suspense>
          </section>

          <section>
            <h3 className="mb-3 text-xs tracking-wide uppercase text-muted-foreground">
              {t("topTracks")}
            </h3>
            <Suspense key={`tracks-${range}`} fallback={<ListSkeleton />}>
              <TracksSection name={name} range={range} />
            </Suspense>
          </section>
        </div>

        <aside className="space-y-8">
          <section>
            {/* h2 (sibling of main-column section h2-equivalents):
                this aside lives at the same logical level as the
                Top artistes / Albums / Tracks sections, not nested
                under them. (#10) */}
            <h2 className="mb-3 text-xs tracking-wide uppercase text-muted-foreground">
              {t("overTime")}
            </h2>
            <Suspense
              key={`activity-${range}`}
              fallback={<Skeleton className="h-56 w-full rounded-xl" />}
            >
              <ActivitySection name={name} range={range} />
            </Suspense>
          </section>

          <section>
            <h2 className="mb-3 text-xs tracking-wide uppercase text-muted-foreground">
              {t("heatmap")}
            </h2>
            <Suspense
              key={`heatmap-${range}`}
              fallback={<Skeleton className="h-40 w-full rounded-xl" />}
            >
              <HeatmapSection name={name} range={range} />
            </Suspense>
          </section>
        </aside>
      </div>
    </PageShell>
  );
}
