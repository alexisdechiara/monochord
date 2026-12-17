import { Suspense } from "react";
import { notFound } from "next/navigation";
import {
  bucketDiscography,
  getArtist,
  getArtistReleaseGroups,
  MusicBrainzError,
  partitionArtistRelations,
  withLookupDeadline,
} from "@/lib/clients/musicbrainz";
import {
  getSimilarArtists,
  getTopRecordingsForArtist,
} from "@/lib/clients/listenbrainz";
import { findBioSource, getBiography } from "@/lib/clients/wikipedia";
import { translatedBio } from "@/lib/ai/usages/artist-bio";
import { PageShell } from "@/components/achordion/page-shell";
import { PageHeader } from "@/components/achordion/page-header";
import {
  EntityHeaderListenerStats,
} from "@/components/achordion/entity-listener-stats";
import { ArtistAvatar } from "@/components/achordion/artist-avatar";
import { resolveArtistImage } from "@/lib/artist-image";
import { fanartArtistUrl } from "@/lib/clients/fanart";
import { mergeTagsAndGenres } from "@/lib/merge-tags-genres";
import { TagChips } from "@/components/achordion/tag-chips";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { ArtistInfoSidebar } from "@/components/achordion/artist-info-sidebar";
import { Biography } from "@/components/achordion/biography";
import { Discography } from "@/components/achordion/discography";
import { DiscographyLoadError } from "@/components/achordion/discography-load-error";
import {
  ExternalLinks,
  categorizeLinks,
} from "@/components/achordion/external-links";
import { FilterPills } from "@/components/achordion/filter-pills";
import type { ArtistExternalLink } from "@/lib/clients/musicbrainz";
import { SimilarArtists } from "@/components/achordion/similar-artists";
import { ArtistOwnerStats } from "@/components/achordion/artist-owner-stats";
import { normalizeArtistRelations, relatedArtistRows } from "@/lib/artist-relations";
import { TopTracksList } from "@/components/achordion/top-tracks-list";
import { Skeleton } from "@/components/ui/skeleton";
import { ArtistArtwork } from "@/components/achordion/artist-artwork";
import { getAudioDbArtist } from "@/lib/clients/theaudiodb";
import { audioDbArtistUrl, pickAudioDbBio, type AudioDbArtist } from "@/lib/audiodb";
import { getLocale, getTranslations } from "next-intl/server";

// Values only; labels come from the `Entity` messages at render time.
const DISCOGRAPHY_TYPES = ["studio", "album", "ep", "single", "all"] as const;
const DISCOGRAPHY_LABEL_KEYS = {
  studio: "albumsEps",
  album: "albums",
  ep: "eps",
  single: "singles",
  all: "all",
} as const;

type DiscographyType = (typeof DISCOGRAPHY_TYPES)[number];

function parseDiscographyType(v: string | undefined): DiscographyType {
  return (DISCOGRAPHY_TYPES as readonly string[]).includes(v ?? "")
    ? (v as DiscographyType)
    : "all";
}

interface PageParams {
  params: Promise<{ mbid: string }>;
  searchParams: Promise<{ type?: string }>;
}

async function BiographySection({
  mbid,
  source,
  socialLinks,
  audioDb,
}: {
  mbid: string;
  source: ReturnType<typeof findBioSource>;
  socialLinks: ArtistExternalLink[];
  /** TheAudioDB record, started by the page: biography fallback. */
  audioDb: Promise<AudioDbArtist | null>;
}) {
  // Wikipedia / Wikidata first, TheAudioDB when they have nothing (or
  // fail). Every lookup is deadline-bound and fails soft: the bio is
  // enrichment and must never hold the page.
  const lang = (await getLocale()).slice(0, 2);
  const wiki = source
    ? await withLookupDeadline(getBiography(source, lang)).catch(() => null)
    : null;
  const footer =
    socialLinks.length > 0 ? <ExternalLinks links={socialLinks} /> : null;
  if (wiki) {
    // No article in the visitor's language: an AI translation made in
    // the background (usage `artistBio`), when there is one.
    const translated = await translatedBio(mbid, lang, wiki).catch(() => null);
    return (
      <Biography
        bio={wiki}
        footer={footer}
        translation={translated ? { text: translated, lang } : undefined}
      />
    );
  }
  const adb = await withLookupDeadline(audioDb).catch(() => null);
  const picked = adb ? pickAudioDbBio(adb, lang) : null;
  if (adb && picked) {
    return (
      <Biography
        bio={{
          title: "",
          extract: picked.text,
          url: audioDbArtistUrl(adb.id),
          source: "TheAudioDB",
          lang: picked.lang,
        }}
        footer={footer}
      />
    );
  }
  return footer ? (
    <div className="border-border/60 bg-card/30 mb-6 rounded-xl border p-5">
      {footer}
    </div>
  ) : null;
}

async function ArtworkSection({
  audioDb,
  name,
}: {
  audioDb: Promise<AudioDbArtist | null>;
  name: string;
}) {
  const adb = await withLookupDeadline(audioDb).catch(() => null);
  return <ArtistArtwork artist={adb} name={name} />;
}

async function ArtistBody({
  mbid,
  discographyType,
}: {
  mbid: string;
  discographyType: DiscographyType;
}) {
  const t = await getTranslations("Entity");
  let artist;
  try {
    artist = await withLookupDeadline(getArtist(mbid));
  } catch (e) {
    // Only a genuine MB "not found" (404) is a real miss → notFound().
    // A deadline (queue saturation) or any transient MB failure
    // (429/5xx/timeout, parse error) goes to the refreshable error
    // boundary instead — otherwise a throttled COLD render turns a real
    // artist into a 404 on first click that "fixes itself" on retry.
    if (e instanceof MusicBrainzError && e.status === 404) notFound();
    throw e;
  }

  const { urls } = partitionArtistRelations(artist);
  const bioSource = findBioSource(urls, (await getLocale()).slice(0, 2));
  // External links split three ways:
  //   streaming → favicon row right under the artist name
  //   social    → favicon row inside the bio block
  //   other     → wiki/discogs/lyrics/etc. in the sidebar
  const { streaming, social, other } = categorizeLinks(urls);

  // Resolve the artist hero image once at the page level so we can
  // (a) feed the chosen URL into <ArtistAvatar> via Next's fetch
  // dedupe (one upstream call shared with the avatar render), and
  // (b) credit fanart.tv in the sidebar when their image won the
  // resolution race. Per fanart.tv ToS we must link back to them
  // whenever we display their imagery.
  const heroImage = await resolveArtistImage(mbid, artist, 256);
  const otherWithCredits: ArtistExternalLink[] =
    heroImage.source === "fanart"
      ? [
          ...other,
          {
            type: "fanart.tv",
            url: fanartArtistUrl(artist.id),
          },
        ]
      : other;
  // Always include MusicBrainz itself in the bio block's social /
  // official sites row so users can jump to the MB entity page from
  // any artist regardless of which other reference links MB editors
  // have wired up. Type is "official homepage" so the dedupe + sort
  // pass treats it as a preferred entry.
  const socialWithMb: ArtistExternalLink[] = [
    ...social,
    {
      type: "official homepage",
      url: `https://musicbrainz.org/artist/${artist.id}`,
    },
  ];

  // Union genres + tags so user-added tags don't disappear behind
  // the curated-genre list. See lib/merge-tags-genres.ts.
  const tags = mergeTagsAndGenres(artist.tags, artist.genres);
  // Not awaited: the banner and the bio fallback stream in.
  const audioDb = getAudioDbArtist(artist.id);

  return (
    <>
      <PageHeader
        leading={
          heroImage.source === "fanart" ? (
            // fanart.tv ToS requires crediting their imagery with a
            // link back. We surface it three ways for redundancy:
            //   1. The hero avatar itself becomes a click-through to
            //      the fanart artist page (one obvious affordance).
            //   2. A hover tooltip names the source ("Photo by
            //      fanart.tv") so users know who provided the image
            //      without having to click.
            //   3. An "fanart.tv" entry lands in the sidebar's Other
            //      Links list, matching how every other reference
            //      source is credited.
            <Tooltip>
              <TooltipTrigger asChild>
                <a
                  href={fanartArtistUrl(artist.id)}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label={`${artist.name} photo on fanart.tv`}
                  className="rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40"
                >
                  <ArtistAvatar
                    mbid={artist.id}
                    name={artist.name}
                    artist={artist}
                    className="size-20 sm:size-24"
                    fallbackClassName="text-2xl"
                  />
                </a>
              </TooltipTrigger>
              <TooltipContent>{t("photoByFanart")}</TooltipContent>
            </Tooltip>
          ) : (
            <ArtistAvatar
              mbid={artist.id}
              name={artist.name}
              artist={artist}
              className="size-20 sm:size-24"
              fallbackClassName="text-2xl"
            />
          )
        }
        eyebrow={
          artist.type && t.has(`artistType.${artist.type}`)
            ? t(`artistType.${artist.type}`)
            : (artist.type ?? t("artist"))
        }
        title={artist.name}
        description={
          artist.disambiguation ? <em>{artist.disambiguation}</em> : undefined
        }
        // No breadcrumb — artist is the top of the entity hierarchy and
        // we don't have an /artists directory page to crumb back to.
        // The "Artist" eyebrow already labels what kind of page this is.
        actions={
          <EntityHeaderListenerStats
            endpoint={`/api/artist/${mbid}/listeners`}
          />
        }
        afterTitle={
          /* Always render the streaming row so the "+ Add sources"
             tile is reachable even when MB has zero streaming rels
             on file for this artist. */
          <ExternalLinks
            links={streaming}
          />
        }
      />
      <Suspense fallback={null}>
        <ArtworkSection audioDb={audioDb} name={artist.name} />
      </Suspense>
      <div className="-mt-2 flex flex-wrap gap-1.5 pb-4">
        <TagChips entity="artist" mbid={artist.id} initialTags={tags} />
      </div>

      {/* The owner's listening of this artist, then the world's: a
          full-width band right under the header. */}
      <Suspense fallback={<Skeleton className="h-40 w-full rounded-xl" />}>
        <ArtistOwnerStats
          mbid={mbid}
          name={artist.name}
          related={relatedArtistRows(normalizeArtistRelations(artist.relations), 30).map(({ mbid, name }) => ({ mbid, name }))}
        />
      </Suspense>

      {/* Single grid that absorbs everything below the hero/tags so
          we can control mobile order independently from desktop
          placement. On lg+ the layout is the original 2-column
          (main + sidebar in row 1, discography + similar artists
          spanning both columns in subsequent rows). On mobile,
          DOM order = visual order, so we rearrange:
            1. main column content
            2. discography
            3. similar artists
            4. sidebar (info + top listeners) — pushed to the bottom

          The sidebar at the bottom on mobile keeps the artist's
          contextual facts (life-span / members / links / top
          listeners) reachable without forcing the user to scroll
          past them to get to the music. */}
      <div className="mt-6 grid grid-cols-1 items-start gap-10 lg:grid-cols-[minmax(0,1fr)_240px]">
        {/* Left column holds ALL the music content — bio, radio, popular
            tracks, discography, similar artists — flowing together in one
            column. Keeping discography and similar here (rather than as
            full-width rows below BOTH columns) lets them rise to fill the
            space when the content above is short — e.g. an artist with no
            popular tracks — instead of being pushed below the taller
            sidebar. DOM order is also the mobile order: content, then the
            sidebar last. */}
        <div className="min-w-0 space-y-12 lg:col-start-1">
          <Suspense
            fallback={<Skeleton className="h-32 w-full rounded-xl" />}
          >
            <BiographySection
              mbid={mbid}
              source={bioSource}
              socialLinks={socialWithMb}
              audioDb={audioDb}
            />
          </Suspense>

          {/* No wrapping <section> here: TopTracksSection renders its own
              when it has tracks and returns null when it doesn't, so an
              artist with no popular tracks gets no empty header + no stray
              column gap. The fallback carries the section during load. */}
          <Suspense
            fallback={
              <section>
                <h2 className="mb-4 text-sm font-semibold tracking-wide uppercase">
                  {t("popularTracks")}
                </h2>
                <ListSkeleton />
              </section>
            }
          >
            <TopTracksSection mbid={mbid} />
          </Suspense>

          <section>
            <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
              <h2 className="text-sm font-semibold tracking-wide uppercase">
                {t("discography")}
              </h2>
              <FilterPills
                param="type"
                active={discographyType}
                options={DISCOGRAPHY_TYPES.map((value) => ({
                  value,
                  label: t(DISCOGRAPHY_LABEL_KEYS[value]),
                }))}
                defaultValue="all"
                ariaLabel={t("discographyType")}
              />
            </div>
            <Suspense key={discographyType} fallback={<DiscographySkeleton />}>
              <DiscographySection
                mbid={mbid}
                type={discographyType}
                artistName={artist.name}
              />
            </Suspense>
          </section>

          <Suspense fallback={<SimilarArtistsSkeleton />}>
            <SimilarArtistsSection mbid={mbid} />
          </Suspense>
        </div>

        {/* Sidebar — DOM-last so it's at the bottom on mobile; the second
            grid column on lg (its own column, independent of the left
            column's height). */}
        <div className="space-y-8 lg:col-start-2">
          <ArtistInfoSidebar
            artist={artist}
            linksOverride={otherWithCredits}
          />
        </div>
      </div>
    </>
  );
}


async function SimilarArtistsSection({ mbid }: { mbid: string }) {
  // 8 instead of 12 — fits 4-up on lg, 2-up on mobile, and saves
  // server CPU cost. The "Fans also like" row is a discovery
  // hint, not exhaustive.
  const similar = await withLookupDeadline(getSimilarArtists(mbid, 8)).catch(
    () => [],
  );
  // Hide the section entirely when there's nothing to show — the
  // heading was leaving an empty card visible for artists with no LB
  // similar-artists data on file.
  if (similar.length === 0) return null;
  const t = await getTranslations("Entity");
  return (
    <section className="mt-16">
      <h2 className="mb-6 text-sm font-semibold tracking-wide uppercase">
        {t("similarArtists")}
      </h2>
      <SimilarArtists artists={similar} />
    </section>
  );
}

function SimilarArtistsSkeleton() {
  return (
    <section className="mt-16">
      <Skeleton className="mb-6 h-4 w-40" />
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
        {Array.from({ length: 8 }).map((_, i) => (
          <div
            key={i}
            className="border-border/60 space-y-2 rounded-xl border p-4"
          >
            <Skeleton className="h-4 w-2/3" />
            <Skeleton className="h-3 w-full" />
          </div>
        ))}
      </div>
    </section>
  );
}

async function DiscographySection({
  mbid,
  type,
  artistName,
}: {
  mbid: string;
  type: DiscographyType;
  artistName: string;
}) {
  // Distinguish a FAILED/slow fetch from a genuinely-empty discography.
  // The old `.catch(() => [])` collapsed both into an empty list, so a
  // transient MusicBrainz timeout rendered as "No releases on file" —
  // wrong (and sticky under the edge cache) for artists who do have a
  // catalog. The deadline is raised above mbFetch's own 8s per-call
  // timeout so a healthy-but-slow single call isn't killed 1s early; a
  // real failure returns null and surfaces a retryable error instead of
  // a false empty state.
  let groups: Awaited<ReturnType<typeof getArtistReleaseGroups>> | null;
  try {
    groups = await withLookupDeadline(getArtistReleaseGroups(mbid), 10_000);
  } catch {
    groups = null;
  }
  if (groups === null) return <DiscographyLoadError />;
  const allBuckets = bucketDiscography(groups);
  const buckets = filterBucketsByType(allBuckets, type);
  return <Discography buckets={buckets} artistName={artistName} />;
}

function filterBucketsByType(
  buckets: ReturnType<typeof bucketDiscography>,
  type: DiscographyType,
): ReturnType<typeof bucketDiscography> {
  if (type === "all") return buckets;
  if (type === "album") return buckets.filter((b) => b.type === "Album");
  if (type === "ep") return buckets.filter((b) => b.type === "EP");
  if (type === "single") return buckets.filter((b) => b.type === "Single");
  // "studio" — Albums + EPs intermingled, sorted newest first.
  // Synthetic "Studio" bucket triggers the type-chip overlay on each
  // cover so users can tell formats apart at a glance (handled by
  // <Discography>).
  const studio = buckets
    .filter((b) => b.type === "Album" || b.type === "EP")
    .flatMap((b) => b.releaseGroups);
  if (studio.length === 0) return [];
  studio.sort((a, b) => {
    const da = a["first-release-date"] ?? "";
    const db = b["first-release-date"] ?? "";
    return db.localeCompare(da);
  });
  return [{ type: "Studio", releaseGroups: studio }];
}

async function TopTracksSection({ mbid }: { mbid: string }) {
  // Deadline-bound + degrade to empty: an unguarded hang here would
  // hold the function open to maxDuration (timeout). Empty (no data, or
  // a degraded fetch) → render nothing so the whole section is hidden
  // rather than showing an empty "Popular tracks" header.
  const items = await withLookupDeadline(
    getTopRecordingsForArtist(mbid),
  ).catch(() => [] as Awaited<ReturnType<typeof getTopRecordingsForArtist>>);
  const top = items.slice(0, 10);
  if (top.length === 0) return null;
  const t = await getTranslations("Entity");
  return (
    <section>
      <h2 className="mb-4 text-sm font-semibold tracking-wide uppercase">
        {t("popularTracks")}
      </h2>
      <TopTracksList
        tracks={top.map((r) => ({
          track_name: r.recording_name,
          recording_mbid: r.recording_mbid,
          artist_name: r.artist_name,
          artist_mbids: r.artist_mbids,
          release_name: r.release_name,
          release_mbid: r.release_mbid,
          listen_count: r.total_listen_count ?? 0,
          caa_id: r.caa_id,
          caa_release_mbid: r.caa_release_mbid,
        }))}
      />
    </section>
  );
}

function DiscographySkeleton() {
  return (
    <div className="space-y-12">
      {Array.from({ length: 2 }).map((_, i) => (
        <div key={i}>
          <Skeleton className="mb-4 h-3 w-20" />
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5">
            {Array.from({ length: 5 }).map((_, j) => (
              <div key={j} className="space-y-2">
                <Skeleton className="aspect-square w-full rounded-md" />
                <Skeleton className="h-3 w-3/4" />
              </div>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}

function ListSkeleton() {
  return (
    <ol className="border-border/60 divide-border/60 divide-y rounded-xl border px-4">
      {Array.from({ length: 6 }).map((_, i) => (
        <li key={i} className="flex items-center gap-3 py-3">
          <Skeleton className="size-4" />
          <Skeleton className="size-10 rounded-md" />
          <Skeleton className="h-4 flex-1" />
        </li>
      ))}
    </ol>
  );
}

export async function generateMetadata({ params }: PageParams) {
  const { mbid } = await params;
  const t = await getTranslations("Entity");
  try {
    const artist = await getArtist(mbid);
    const topGenre =
      artist.genres
        ?.slice()
        .sort((a, b) => b.count - a.count)[0]?.name?.toLowerCase() ??
      null;
    const country = artist.country ?? null;
    const details = [topGenre ? capitalize(topGenre) : null, country]
      .filter(Boolean)
      .join(" · ");
    const description = details
      ? t("detailsOnMonochord", { details })
      : t("onMonochord", { title: artist.name });
    return {
      title: artist.name,
      description: description,
      openGraph: {
        title: artist.name,
        description: description,
        type: "profile",
      },
      twitter: {
        card: "summary_large_image" as const,
        title: artist.name,
        description: description,
      },
    };
  } catch {
    return { title: t("artist") };
  }
}

function capitalize(s: string): string {
  return s.charAt(0).toUpperCase() + s.slice(1);
}

export default async function ArtistPage({
  params,
  searchParams,
}: PageParams) {
  const { mbid } = await params;
  const sp = await searchParams;
  const discographyType = parseDiscographyType(sp.type);
  return (
    <PageShell>
      <Suspense fallback={<ArtistPageSkeleton />}>
        <ArtistBody mbid={mbid} discographyType={discographyType} />
      </Suspense>
    </PageShell>
  );
}

/** Full-page skeleton shown during the initial `getArtist` wait.
 *  Mirrors the real layout (avatar circle + title block, sidebar,
 *  discography grid, similar-artists row) so the user sees the page
 *  shape immediately — perceived load time drops even when MB is
 *  rate-limited and the actual artist data is 10+ seconds out. */
function ArtistPageSkeleton() {
  return (
    <div className="space-y-12 pt-8">
      {/* Header: avatar + eyebrow / title / disambiguation + actions */}
      <div className="flex items-start gap-5">
        <Skeleton className="size-20 shrink-0 rounded-full sm:size-24" />
        <div className="min-w-0 flex-1 space-y-2">
          <Skeleton className="h-3 w-20" />
          <Skeleton className="h-9 w-72 max-w-full" />
          <Skeleton className="h-4 w-48" />
          <div className="flex flex-wrap gap-1.5 pt-2">
            {Array.from({ length: 5 }).map((_, i) => (
              <Skeleton key={i} className="h-6 w-16 rounded-full" />
            ))}
          </div>
        </div>
      </div>

      {/* Body grid — bio + radio + popular tracks on the left, sidebar
          on the right, mirroring the real lg:grid-cols-[minmax(0,1fr)_240px]. */}
      <div className="grid grid-cols-1 gap-10 lg:grid-cols-[minmax(0,1fr)_240px]">
        <div className="min-w-0 space-y-12">
          <Skeleton className="h-32 w-full rounded-xl" />
          <Skeleton className="h-24 w-full rounded-2xl" />
          <div>
            <Skeleton className="mb-4 h-3 w-32" />
            <div className="border-border/60 divide-border/60 divide-y rounded-xl border px-4">
              {Array.from({ length: 6 }).map((_, i) => (
                <div key={i} className="flex items-center gap-3 py-3">
                  <Skeleton className="size-4" />
                  <Skeleton className="size-10 rounded-md" />
                  <Skeleton className="h-4 flex-1" />
                </div>
              ))}
            </div>
          </div>
        </div>
        <aside className="space-y-6">
          {Array.from({ length: 3 }).map((_, i) => (
            <div key={i} className="space-y-2">
              <Skeleton className="h-3 w-20" />
              <Skeleton className="h-4 w-full" />
            </div>
          ))}
        </aside>
      </div>

      {/* Discography */}
      <div>
        <Skeleton className="mb-4 h-3 w-32" />
        <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5">
          {Array.from({ length: 5 }).map((_, i) => (
            <div key={i} className="space-y-2">
              <Skeleton className="aspect-square w-full rounded-md" />
              <Skeleton className="h-3 w-3/4" />
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
