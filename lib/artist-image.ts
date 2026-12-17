import "server-only";

import {
  getArtist,
  partitionArtistRelations,
  type ArtistDetail,
} from "@/lib/clients/musicbrainz";
import { getArtistImageFromWikidata } from "@/lib/clients/wikidata";
import { getArtistImageFromFanart } from "@/lib/clients/fanart";
import { getDeezerArtistPicture } from "@/lib/clients/deezer";
import { nameKey, readCached, writeCached } from "@/lib/lookup-cache";

/**
 * One photo per artist, shared by every surface (avatars, the artist
 * page, its share card, /api/artist-image, the cache warm-up). Cached on
 * the volume by MBID, and under the artist's name for MBID-less rows.
 */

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

/** Cached image for an MBID, or `undefined` when it has never been
 *  resolved. Reads the volume only: no upstream call. */
export async function cachedArtistImageByMbid(
  mbid: string,
): Promise<string | null | undefined> {
  const cached = await readCached(ARTIST_IMAGE_CACHE, `v3:mbid:${mbid}`);
  return cached.hit ? decodeResolved(cached.value).url : undefined;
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

