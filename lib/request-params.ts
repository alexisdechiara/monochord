/**
 * Pure checks for query parameters that end up in cache keys or in the
 * MusicBrainz queue. Anything that fails them is rejected before it can
 * cost an upstream call or a cache entry.
 */

const MBID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** A well-formed MBID (lower-cased), or null. */
export function parseMbid(raw: string | null | undefined): string | null {
  const v = raw?.trim() ?? "";
  return MBID_RE.test(v) ? v.toLowerCase() : null;
}

/** Longest artist / album / track name accepted in a lookup. */
export const MAX_NAME_LENGTH = 300;

/** A trimmed name of reasonable length, "" when absent, null when too long. */
export function parseName(raw: string | null | undefined): string | null {
  const v = raw?.trim() ?? "";
  return v.length > MAX_NAME_LENGTH ? null : v;
}

/** Image widths the app asks for; any other value snaps to the nearest one. */
export const IMAGE_WIDTHS = [64, 128, 256, 512, 1024] as const;

export function snapImageWidth(raw: string | null | undefined, fallback = 128): number {
  const n = raw ? parseInt(raw, 10) : NaN;
  if (!Number.isFinite(n) || n <= 0) return fallback;
  let best: number = IMAGE_WIDTHS[0];
  for (const w of IMAGE_WIDTHS) if (Math.abs(w - n) < Math.abs(best - n)) best = w;
  return best;
}

/** decodeURIComponent that returns null instead of throwing on a bad `%`. */
export function safeDecode(raw: string): string | null {
  try {
    return decodeURIComponent(raw);
  } catch {
    return null;
  }
}

// `/<entity>/<id>…` routes whose id must be an MBID. Sibling static
// segments (`lookup`, `by-isrc`) are not ids and are let through.
const ENTITY_PATH_RE =
  /^\/(?:artist|release-group|recording|release|embed\/(?:track|album)|api\/(?:artist|release-group|recording))\/([^/]+)/;
const STATIC_SEGMENTS = new Set(["lookup", "by-isrc"]);

/**
 * True for an entity URL whose id isn't an MBID (`/artist/not-an-id`).
 * The proxy answers those with a 404 before any MusicBrainz call.
 */
export function isMalformedEntityPath(pathname: string): boolean {
  const m = ENTITY_PATH_RE.exec(pathname);
  if (!m) return false;
  const id = safeDecode(m[1]);
  if (id === null) return true;
  return !STATIC_SEGMENTS.has(id) && parseMbid(id) === null;
}
