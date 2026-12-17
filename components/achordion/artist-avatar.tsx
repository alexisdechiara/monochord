import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import {
  getArtist,
  partitionArtistRelations,
  type ArtistDetail,
} from "@/lib/clients/musicbrainz";
import { getArtistImageFromWikidata } from "@/lib/clients/wikidata";
import { getArtistImageFromFanart } from "@/lib/clients/fanart";
import { getDeezerArtistPicture } from "@/lib/clients/deezer";
import { nameKey, readCached, writeCached } from "@/lib/lookup-cache";
import { cn } from "@/lib/utils";
import { artistColor, artistInitial } from "@/lib/artist-color";
import { cachedImageSrc } from "@/lib/image-proxy";

interface ArtistAvatarProps {
  /** Artist MBID — drives the Wikidata/fanart lookup and the DiceBear
   *  fallback seed. When null/absent (e.g. a ListenBrainz stats row with
   *  no mapped MBID) we skip the lookup and seed DiceBear by name, so the
   *  avatar is a geometric shape rather than a blank circle. */
  mbid?: string | null;
  /** Display name used for alt text and the initial fallback. */
  name: string;
  /**
   * Pre-fetched MB artist detail. Pass when the caller already has
   * the full artist (so we share a single MB request via Next's auto-
   * dedupe) — the artist page does this. Otherwise we fetch on demand.
   */
  artist?: ArtistDetail | null;
  /** Tailwind sizing class (e.g. "size-9"). */
  className?: string;
  fallbackClassName?: string;
  /** Width passed to Commons' resizer. Default 512 covers hero avatars. */
  width?: number;
}

/** Where the resolved image URL came from. Surfaces to the artist
 *  page so it can attribute fanart.tv per their ToS. */
export type ArtistImageSource = "wikidata" | "fanart" | "deezer" | null;

export interface ResolvedArtistImage {
  url: string | null;
  source: ArtistImageSource;
}

/**
 * Resolve an MB artist MBID to an image URL with provenance. Tries
 * Wikidata `P18` → fanart.tv `artistthumb` in that order. Wikidata
 * has the better "uses Wikipedia photo" coverage; fanart.tv covers
 * pop / contemporary / electronic where Wikidata is sparse.
 *
 * Returns `{ url, source }` so callers that need to credit fanart.tv
 * (per their ToS) know whether the displayed image came from there.
 *
 * Exported separately because the artist page calls this directly to
 * decide whether to add the fanart.tv attribution link. The avatar
 * component below uses the same helper.
 */
export async function resolveArtistImage(
  mbid: string,
  artist: ArtistDetail | null | undefined,
  // Kept for call-site compatibility. Every surface now shares one image
  // per artist at ARTIST_IMAGE_WIDTH, so the avatar, the artist page and
  // the share card reuse the same cached lookup.
  _width?: number,
  name?: string,
): Promise<ResolvedArtistImage> {
  const cacheKey = `v3:mbid:${mbid}`;
  const cached = await readCached(ARTIST_IMAGE_CACHE, cacheKey);
  if (cached.hit) return decodeResolved(cached.value);

  // In-flight dedupe: the overview fires a dozen avatar lookups at once.
  const pending = inFlight.get(mbid);
  if (pending) return pending;
  const run = (async () => {
    try {
      const { result, transient } = await resolveUncached(mbid, artist, name);
      // A miss caused by a failed MusicBrainz call (busy queue, timeout)
      // is not cached: the next visit tries again.
      if (result.url || !transient) {
        await writeCached(ARTIST_IMAGE_CACHE, cacheKey, encodeResolved(result));
      }
      const displayName = name || artist?.name;
      if (result.url && displayName) {
        await writeCached(
          ARTIST_IMAGE_CACHE,
          `v3:name:${nameKey(displayName)}`,
          encodeResolved(result),
        );
      }
      return result;
    } finally {
      inFlight.delete(mbid);
    }
  })();
  inFlight.set(mbid, run);
  return run;
}

/** Cached image for an artist known only by name (set whenever the same
 *  artist was resolved by MBID with that name), or a miss. */
export async function cachedArtistImageByName(
  name: string,
): Promise<string | null | undefined> {
  const cached = await readCached(ARTIST_IMAGE_CACHE, `v3:name:${nameKey(name)}`);
  return cached.hit ? decodeResolved(cached.value).url : undefined;
}

const ARTIST_IMAGE_CACHE = "artist-images.json";
const ARTIST_IMAGE_WIDTH = 330;
const inFlight = new Map<string, Promise<ResolvedArtistImage>>();

function encodeResolved(r: ResolvedArtistImage): string | null {
  return r.url ? JSON.stringify(r) : null;
}

function decodeResolved(v: string | null): ResolvedArtistImage {
  if (!v) return { url: null, source: null };
  try {
    const r = JSON.parse(v) as ResolvedArtistImage;
    return { url: r.url ?? null, source: r.source ?? null };
  } catch {
    return { url: null, source: null };
  }
}

async function resolveUncached(
  mbid: string,
  artist: ArtistDetail | null | undefined,
  name: string | undefined,
): Promise<{ result: ResolvedArtistImage; transient: boolean }> {
  let detail = artist;
  let transient = false;
  if (!detail) {
    try {
      detail = await getArtist(mbid);
    } catch {
      // MusicBrainz unreachable or queue too long: fall through to the
      // MBID-keyed and name-keyed sources, and don't cache a miss.
      transient = true;
    }
  }
  if (detail) {
    const { urls } = partitionArtistRelations(detail);
    const wikidataUrl = urls.find((u) => /wikidata\.org/i.test(u.url))?.url;
    if (wikidataUrl) {
      const wd = await getArtistImageFromWikidata(
        wikidataUrl,
        ARTIST_IMAGE_WIDTH,
      ).catch(() => null);
      if (wd) return { result: { url: wd, source: "wikidata" }, transient };
    }
  }
  const fa = await getArtistImageFromFanart(mbid).catch(() => null);
  if (fa) return { result: { url: fa, source: "fanart" }, transient };
  const deezerName = name || detail?.name;
  if (deezerName) {
    const dz = await getDeezerArtistPicture(deezerName).catch(() => null);
    if (dz) return { result: { url: dz, source: "deezer" }, transient };
  }
  return { result: { url: null, source: null }, transient };
}

/**
 * Avatar for an MB artist. Self-resolves: looks up the artist's
 * Wikidata link via MB url-rels, fetches the P18 image filename, and
 * builds a Commons-hosted thumbnail. Falls back to a DiceBear shape
 * keyed by MBID when there's no Wikidata image. Always async — wrap
 * in Suspense at the call site if you don't want to block the parent.
 *
 * Next's request-scoped fetch dedupe means multiple ArtistAvatars on
 * the same page (or page + sidebar) for the same MBID share a single
 * MB request. The MB and Wikidata caches make repeat visits ~free.
 */
export async function ArtistAvatar({
  mbid,
  name,
  artist,
  className,
  fallbackClassName,
  // 256px covers the largest place we render this avatar (the artist
  // page hero at size-24 = 96px CSS, which is 288px on a 3× mobile)
  // with a small headroom for retina, and Wikipedia/Wikidata round-
  // up to ~320px on the standard thumbnail ladder. Asking for 512
  // here was triggering Wikipedia to serve the 960px cached variant
  // — ~280KB instead of ~30KB on artist hero loads. Lighthouse
  // image-delivery-insight flagged this as ~95% wasted bytes on the
  // largest image on the artist page. Callers that legitimately need
  // a bigger size (none today) can override via the `width` prop.
  width = 256,
}: ArtistAvatarProps) {
  // The Wikidata/fanart chain is MBID-keyed; with no MBID there's nothing
  // to resolve, so skip straight to the name-seeded DiceBear fallback.
  const { url } = mbid
    ? await resolveArtistImage(mbid, artist, width, name)
    : { url: null };
  const color = artistColor({ mbid, name });
  return (
    <Avatar className={className}>
      {url && <AvatarImage src={cachedImageSrc(url, 160)} alt={name} />}
      <AvatarFallback
        className={cn("font-semibold", fallbackClassName)}
        style={{ backgroundColor: color.bg, color: color.ink }}
      >
        <span aria-hidden>{artistInitial(name)}</span>
      </AvatarFallback>
    </Avatar>
  );
}
