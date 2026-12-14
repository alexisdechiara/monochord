/**
 * A 302 redirect a shared HTTP cache can store.
 *
 * Same-origin targets are passed as relative paths: behind a reverse proxy
 * the standalone server's `request.url` carries its bind address
 * (`0.0.0.0:3000`), not the public host, so an absolute URL built from it
 * would send visitors to an unreachable origin.
 *
 * The entity-link lookup routes (`/artist/lookup`, `/release-group/lookup`,
 * `/recording/lookup`) blanket every chart/explore page and resolve a
 * stable `(name → MBID)` mapping via a MusicBrainz search before redirecting.
 * `Response.redirect()` sets no Cache-Control, so EVERY hit re-runs that MB
 * search — and a crawler re-walking a chart page's ~30–60 entity links turns
 * into a burst of redirect responses + MB searches + 429s + CPU (observed as
 * periodic spikes in Vercel Observability).
 *
 * A resolved lookup is effectively immutable, so cache the matched redirect
 * long: a repeat hit of the same lookup URL (a re-crawl, or any second user)
 * is served from the edge with no function invocation and no MB call. The
 * no-match fallback caches briefly, since a no-match today may resolve once
 * MB's data or our mapping catches up.
 */
export function cachedRedirect(
  to: URL | string,
  { matched }: { matched: boolean },
): Response {
  return new Response(null, {
    status: 302,
    headers: {
      Location: to.toString(),
      "Cache-Control": matched
        ? "public, max-age=3600, s-maxage=604800, stale-while-revalidate=86400"
        : "public, max-age=60, s-maxage=600",
    },
  });
}

/**
 * A non-cacheable 302. For responses that depend on per-request state — the
 * per-IP rate-limit fallback — which must NOT be stored in the shared,
 * URL-keyed edge cache (or one throttled bot would poison a popular lookup
 * URL into a `/search` redirect for every visitor).
 */
export function uncachedRedirect(to: URL | string): Response {
  return new Response(null, {
    status: 302,
    headers: { Location: to.toString(), "Cache-Control": "private, no-store" },
  });
}

/**
 * No-match fallback for the lookup routes. Monochord has no search page
 * of its own, so a name we couldn't resolve goes to MusicBrainz's search
 * for that entity type (or home when there's nothing to search for).
 */
export function noMatchUrl(
  type: "artist" | "release_group" | "recording",
  query: string,
): string {
  if (!query) return "/";
  const u = new URL("https://musicbrainz.org/search");
  u.searchParams.set("query", query);
  u.searchParams.set("type", type);
  return u.toString();
}

/**
 * Next.js prefetches every visible `<Link>`, lookup links included.
 * Answering those prefetches would run one MusicBrainz search per link
 * on every page view (the opposite of lookup-at-click), and a no-match
 * redirect to musicbrainz.org fails the client's RSC fetch with a CORS
 * error. So prefetches get an empty, uncached 204; the real click does
 * the lookup.
 */
export function isRouterPrefetch(request: Request): boolean {
  return request.headers.get("next-router-prefetch") === "1";
}

export function skipPrefetch(): Response {
  return new Response(null, { status: 204, headers: { "Cache-Control": "private, no-store" } });
}
