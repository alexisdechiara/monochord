/**
 * Remote covers and artist photos served from Monochord's own disk,
 * converted to AVIF (or WebP): `/img?u=<source>&w=<width>`. Pure and
 * client-safe; the server side is lib/image-cache.ts and app/img/route.ts.
 */

/** Widths a picture is stored at. A request is rounded up to one of them. */
export const IMAGE_WIDTHS = [96, 160, 320, 640] as const;
export type ImageWidth = (typeof IMAGE_WIDTHS)[number];

/** Hosts whose pictures can be cached: the ones CSP `img-src` already trusts for covers and photos. */
const HOST_RULES: RegExp[] = [
  /^coverartarchive\.org$/,
  /^(?:[a-z0-9-]+\.)*archive\.org$/,
  /^upload\.wikimedia\.org$/,
  /^assets\.fanart\.tv$/,
  /^(?:r2|www)\.theaudiodb\.com$/,
  /^[a-z0-9-]+\.mzstatic\.com$/,
  /^(?:[a-z0-9-]+\.)*dzcdn\.net$/,
];

/** An https URL on one of the trusted picture hosts. */
export function isCacheableImageUrl(raw: string): boolean {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return false;
  }
  if (url.protocol !== "https:" || url.username || url.password || url.port) return false;
  return HOST_RULES.some((r) => r.test(url.hostname));
}

/** Smallest stored width at least `px` wide (the largest one past that). */
export function imageWidth(px: number): ImageWidth {
  for (const w of IMAGE_WIDTHS) if (px <= w) return w;
  return IMAGE_WIDTHS[IMAGE_WIDTHS.length - 1];
}

/**
 * The local address of a remote picture shown `displayPx` CSS pixels
 * wide (doubled for sharp screens). Anything that can't be cached is
 * returned unchanged.
 */
export function cachedImageSrc(src: string, displayPx: number): string {
  if (!isCacheableImageUrl(src)) return src;
  return `/img?w=${imageWidth(displayPx * 2)}&u=${encodeURIComponent(src)}`;
}

/** Reads `/img` parameters; null when either is unusable. */
export function parseImageRequest(params: URLSearchParams): { url: string; width: ImageWidth } | null {
  const url = params.get("u") ?? "";
  const w = Number(params.get("w"));
  if (url.length > 2048 || !isCacheableImageUrl(url)) return null;
  if (!(IMAGE_WIDTHS as readonly number[]).includes(w)) return null;
  return { url, width: w as ImageWidth };
}
