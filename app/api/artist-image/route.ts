import {
  cachedArtistImageByMbid,
  cachedArtistImageByName,
  resolveArtistImage,
} from "@/lib/artist-image";
import { resolveArtistMbidByName } from "@/lib/clients/musicbrainz";
import { checkRateLimit } from "@/lib/rate-limit";
import { getDeezerArtistPicture } from "@/lib/clients/deezer";
import { parseMbid, parseName, snapImageWidth } from "@/lib/request-params";

// Browser cache: 1h fresh, 24h stale-while-revalidate. Artist images
// change rarely; a stale response in flight is fine.
const NO_STORE = { "Cache-Control": "no-store" };

const CACHE_HEADERS = {
  "Cache-Control":
    "public, max-age=3600, s-maxage=3600, stale-while-revalidate=86400",
};

/**
 * Resolve an MB artist MBID to a hosted thumbnail URL.
 *
 * Delegates to the SAME `resolveArtistImage` pipeline the artist-page
 * hero and the OG image use — Wikidata `P18` → fanart.tv `artistthumb`
 * → null — so a lazy list/typeahead avatar gets identical coverage to
 * the hero. (It previously did only the Wikidata half, so fanart-only
 * artists showed a real photo on their page but a DiceBear in every
 * list.) Server-side because that chain makes several private-cache
 * GETs we don't want exposed via CORS.
 *
 * Returns `{ url: string | null }`. Null when neither source has an
 * image; the client falls back to the artist-colour initial tile.
 * Results are kept across deploys in DATA_DIR (lib/lookup-cache.ts).
 */
export async function GET(request: Request) {
  const url = new URL(request.url);
  // Validate before anything reaches the MusicBrainz queue or the disk
  // cache: a malformed MBID, a huge name or an odd width would each cost
  // an upstream call and a cache entry.
  const mbidRaw = url.searchParams.get("mbid")?.trim() ?? "";
  const mbid = mbidRaw ? parseMbid(mbidRaw) : "";
  const name = parseName(url.searchParams.get("name"));
  if (mbid === null || name === null || (!mbid && !name)) {
    return Response.json({ url: null }, { status: 400, headers: NO_STORE });
  }
  const size = snapImageWidth(url.searchParams.get("width"));

  // An answer already on the volume costs no upstream call, so it doesn't
  // count against the rate limit: a page full of avatars (or a visitor
  // browsing quickly) never sees known photos refused.
  const known = mbid
    ? await cachedArtistImageByMbid(mbid)
    : await cachedArtistImageByName(name);
  if (known !== undefined) {
    return Response.json(
      { url: known },
      { headers: known ? CACHE_HEADERS : NO_STORE },
    );
  }

  const limit = await checkRateLimit("image", request);
  if (!limit.ok) {
    return Response.json({ url: null }, { status: 429 });
  }

  try {
    let imageUrl: string | null = null;
    if (mbid) {
      // Same cached resolution as the artist page and its share card.
      imageUrl = (await resolveArtistImage(mbid, undefined, size, name)).url;
    } else {
      // Name only (a ListenBrainz row that never mapped to an MBID), and no
      // photo known yet for that name: Deezer (no MusicBrainz call), then
      // resolve the name to an MBID. See #106.
      imageUrl =
        (await getDeezerArtistPicture(name)) ??
        (await (async () => {
          const resolvedMbid = await resolveArtistMbidByName(name);
          return resolvedMbid
            ? (await resolveArtistImage(resolvedMbid, undefined, size, name)).url
            : null;
        })());
    }
    // Don't let the browser hold on to a miss: it may come from a busy
    // upstream, and the server-side cache already absorbs repeat lookups.
    return Response.json(
      { url: imageUrl },
      { headers: imageUrl ? CACHE_HEADERS : NO_STORE },
    );
  } catch {
    return Response.json({ url: null }, { headers: NO_STORE });
  }
}
