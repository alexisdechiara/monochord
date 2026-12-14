import { resolveArtistImage } from "@/components/achordion/artist-avatar";
import { resolveArtistMbidByName } from "@/lib/clients/musicbrainz";
import { checkRateLimit } from "@/lib/rate-limit";
import { getDeezerArtistPicture } from "@/lib/clients/deezer";
import { cachedLookup, nameKey } from "@/lib/lookup-cache";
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
  const limit = await checkRateLimit("image", request);
  if (!limit.ok) {
    return Response.json({ url: null }, { status: 429 });
  }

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

  try {
    // "v2": earlier entries held non-standard Wikimedia widths.
    const key = mbid
      ? `v2:mbid:${mbid}:${size}`
      : `v2:name:${nameKey(name)}:${size}`;
    const imageUrl = await cachedLookup("artist-images.json", key, async () => {
      if (mbid) {
        return (await resolveArtistImage(mbid, undefined, size, name)).url;
      }
      // Name only (a ListenBrainz row that never mapped to an MBID): try
      // Deezer first, which needs no MusicBrainz call, then resolve the
      // name to an MBID for Wikidata / fanart.tv. See #106.
      const dz = await getDeezerArtistPicture(name);
      if (dz) return dz;
      const resolvedMbid = await resolveArtistMbidByName(name);
      if (!resolvedMbid) return null;
      return (await resolveArtistImage(resolvedMbid, undefined, size, name)).url;
    });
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
