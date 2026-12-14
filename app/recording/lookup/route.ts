import {
  searchRecordings,
  withLookupDeadline,
} from "@/lib/clients/musicbrainz";
import { cachedRedirect, noMatchUrl, uncachedRedirect, isRouterPrefetch, skipPrefetch } from "@/lib/lookup-redirect";
import { checkRateLimit } from "@/lib/rate-limit";

/**
 * Resolve `?artist=…&title=…` to a MusicBrainz recording MBID and
 * redirect to /recording/<mbid>. Mirrors /release-group/lookup —
 * deferred resolution so chart rows / scrobble fallbacks don't hit
 * MB's 1 req/sec rate limit at render time.
 *
 * Falls back to MusicBrainz search on no match so users always land
 * somewhere useful.
 */
export async function GET(request: Request) {
  if (isRouterPrefetch(request)) return skipPrefetch();
  const url = new URL(request.url);
  const artist = url.searchParams.get("artist")?.trim() ?? "";
  const title = url.searchParams.get("title")?.trim() ?? "";
  // Over per-IP budget (a crawler following every lookup link) → skip the
  // MB search and send them to MusicBrainz search. Fail-open on any limiter error.
  const limit = await checkRateLimit("lookup", request);
  if (!limit.ok) {
    const q = `${artist} ${title}`.trim();
    return uncachedRedirect(
      noMatchUrl("recording", q),
    );
  }
  if (!artist || !title) {
    // RSC prefetch hits these eagerly — empty params shouldn't 400.
    // Redirect to MusicBrainz search with whatever we have so the user lands
    // somewhere useful and the logs stay quiet.
    const fallback = title || artist;
    return cachedRedirect(
      noMatchUrl("recording", fallback),
      { matched: false },
    );
  }
  try {
    const q = `recording:"${title.replace(/"/g, '\\"')}" AND artist:"${artist.replace(/"/g, '\\"')}"`;
    const results = await withLookupDeadline(searchRecordings(q, 5));
    const top = results[0];
    if (top?.id) {
      return cachedRedirect(`/recording/${top.id}`, {
        matched: true,
      });
    }
  } catch {
    /* fall through */
  }
  return cachedRedirect(
    noMatchUrl("recording", `${artist} ${title}`),
    { matched: false },
  );
}
