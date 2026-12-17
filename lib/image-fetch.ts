/**
 * Fetching a remote picture for the image cache (lib/image-cache.ts):
 * redirects are followed by hand, at most 3, and each one must land
 * back on a trusted host (lib/image-proxy.ts), so a cover URL can never
 * make the server fetch something else. No `server-only`: unit-tested.
 */
import { fetchWithTimeout } from "./fetch-timeout.ts";
import { isCacheableImageUrl } from "./image-proxy.ts";

export const MAX_SOURCE_BYTES = 15 * 1024 * 1024;

type Fetch = (url: string, init: RequestInit) => Promise<Response>;

const defaultFetch: Fetch = (url, init) => fetchWithTimeout(url, init, 10_000);

export async function fetchImageSource(url: string, fetchImpl: Fetch = defaultFetch): Promise<Buffer> {
  let current = url;
  for (let hop = 0; hop < 4; hop++) {
    if (!isCacheableImageUrl(current)) throw new Error("untrusted host");
    const res = await fetchImpl(current, { redirect: "manual", headers: { accept: "image/*" } });
    if (res.status >= 300 && res.status < 400) {
      const next = res.headers.get("location");
      if (!next) throw new Error("redirect without location");
      current = new URL(next, current).toString();
      continue;
    }
    if (!res.ok) throw new Error(`status ${res.status}`);
    if (!(res.headers.get("content-type") ?? "image/").startsWith("image/")) throw new Error("not an image");
    const length = Number(res.headers.get("content-length") ?? 0);
    if (length > MAX_SOURCE_BYTES) throw new Error("too big");
    const body = Buffer.from(await res.arrayBuffer());
    if (body.byteLength > MAX_SOURCE_BYTES) throw new Error("too big");
    return body;
  }
  throw new Error("too many redirects");
}
