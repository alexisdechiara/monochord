import { preferredFormat } from "@/lib/image-encode";
import { imageKey, queueImage, readCachedImage } from "@/lib/image-cache";
import { parseImageRequest } from "@/lib/image-proxy";
import { checkRateLimit } from "@/lib/rate-limit";

/**
 * A remote cover or artist photo from Monochord's own disk, as AVIF or
 * WebP at a fixed width. Not converted yet: the conversion is queued
 * and the browser is sent to the original for now (no-store, so the
 * next view gets the converted file).
 */
export async function GET(request: Request) {
  const parsed = parseImageRequest(new URL(request.url).searchParams);
  if (!parsed) return new Response("Bad image request", { status: 400 });
  const key = imageKey(parsed.url, parsed.width);
  const hit = await readCachedImage(key, preferredFormat(request.headers.get("accept")));
  if (hit) {
    return new Response(new Uint8Array(hit.body), {
      headers: {
        "Content-Type": `image/${hit.format}`,
        "Cache-Control": "public, max-age=2592000, stale-while-revalidate=86400",
        Vary: "Accept",
        "X-Monochord-Image": "hit",
      },
    });
  }
  // Only misses cost an upstream fetch: they share the photo lookups' budget.
  const limit = await checkRateLimit("image", request);
  if (limit.ok) queueImage(parsed.url, parsed.width);
  return new Response(null, {
    status: 307,
    headers: { Location: parsed.url, "Cache-Control": "no-store", "X-Monochord-Image": "miss" },
  });
}
