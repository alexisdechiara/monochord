/**
 * Per-IP rate limiting, in the memory of the process.
 *
 * Monochord runs as a single Docker container, so a process-local
 * sliding window is enough: no shared store (Redis / Upstash) needed.
 * Each kind of route has its own budget. Old timestamps are pruned on
 * every check, and idle keys are swept periodically so the map can't
 * grow without bound under a crawler walking many IPs.
 *
 * Distinct from `lib/clients/musicbrainz.ts`'s outbound limiter (which
 * caps how fast WE talk to MusicBrainz).
 */

export type RateLimitKind =
  | "cover"
  | "image"
  | "page"
  | "nav"
  | "preview"
  | "lookup"
  | "auth"
  | "search"
  | "catalog";

const LIMITS: Record<RateLimitKind, { limit: number; windowMs: number }> = {
  // Cover and photo lookups are cached on disk (lib/lookup-cache.ts), so
  // these mostly guard the uncached path. A profile page shows ~30
  // avatars and covers; 60 a minute starved normal browsing.
  cover: { limit: 240, windowMs: 60_000 },
  image: { limit: 240, windowMs: 60_000 },
  // A page load fires the page + RSC prefetches + lazy API calls.
  page: { limit: 600, windowMs: 60_000 },
  // Prefetches and RSC navigations (headers anyone can send, so they
  // are counted too): a dense page prefetches a few hundred links.
  nav: { limit: 1500, windowMs: 60_000 },
  // Link-preview crawlers: a shared link unfurls in a handful of hits.
  preview: { limit: 120, windowMs: 60_000 },
  // Lookup routes run a MusicBrainz search on a cache miss.
  lookup: { limit: 30, windowMs: 60_000 },
  // Token sign-in and setup: each attempt asks ListenBrainz to check a
  // token, so guessing is slow and can't flood ListenBrainz.
  auth: { limit: 10, windowMs: 60_000 },
  // Header search: typing fires a request per pause (debounced), and
  // each one may run a MusicBrainz search.
  search: { limit: 60, windowMs: 60_000 },
  // The MusicBrainz part of the header search: each one takes a place in
  // the instance-wide MusicBrainz queue (1 request/s), so a single
  // visitor typing fast must not slow every artist and album page.
  catalog: { limit: 12, windowMs: 60_000 },
};

const SWEEP_EVERY_MS = 5 * 60_000;

export interface SlidingWindowLimiter {
  /** Returns true when the hit is allowed (and records it). */
  hit(key: string, now?: number): boolean;
  /** Number of tracked keys (for tests). */
  size(): number;
}

export function createSlidingWindowLimiter(
  limit: number,
  windowMs: number,
): SlidingWindowLimiter {
  const hits = new Map<string, number[]>();
  let lastSweep = 0;

  function sweep(now: number) {
    if (now - lastSweep < SWEEP_EVERY_MS) return;
    lastSweep = now;
    for (const [key, times] of hits) {
      const last = times[times.length - 1];
      if (last === undefined || now - last >= windowMs) hits.delete(key);
    }
  }

  return {
    hit(key, now = Date.now()) {
      sweep(now);
      const times = (hits.get(key) ?? []).filter((t) => now - t < windowMs);
      if (times.length >= limit) {
        hits.set(key, times);
        return false;
      }
      times.push(now);
      hits.set(key, times);
      return true;
    },
    size() {
      return hits.size;
    },
  };
}

const limiters = new Map<RateLimitKind, SlidingWindowLimiter>();

function limiterFor(kind: RateLimitKind): SlidingWindowLimiter {
  let l = limiters.get(kind);
  if (!l) {
    const { limit, windowMs } = LIMITS[kind];
    l = createSlidingWindowLimiter(limit, windowMs);
    limiters.set(kind, l);
  }
  return l;
}

/** Which request header names the client (`TRUST_PROXY_HEADER`). */
export type ProxyHeaderMode = "x-forwarded-for" | "x-real-ip" | "none";

export function proxyHeaderMode(raw: string | undefined): ProxyHeaderMode {
  const v = raw?.trim().toLowerCase();
  return v === "x-real-ip" || v === "none" ? v : "x-forwarded-for";
}

/**
 * Client-IP extraction for rate-limit keying.
 *
 * - `x-forwarded-for` (default): the rightmost entry, i.e. the address
 *   the closest proxy saw. Traefik (Dokploy), Caddy and nginx with
 *   `$proxy_add_x_forwarded_for` all append it, and the client can only
 *   forge the entries to its left.
 * - `x-real-ip`: only behind a proxy that overwrites the header
 *   (Traefik does; Caddy and a default nginx pass the client's value on).
 * - `none`: every request shares one bucket. For a container reached
 *   without a proxy, where any header could be forged.
 */
export function getClientIp(
  request: Pick<Request, "headers">,
  mode: ProxyHeaderMode = proxyHeaderMode(process.env.TRUST_PROXY_HEADER),
): string {
  if (mode === "x-real-ip") {
    const realIp = request.headers.get("x-real-ip")?.trim();
    return realIp || "unknown";
  }
  if (mode === "x-forwarded-for") {
    const fwd = request.headers.get("x-forwarded-for");
    const last = fwd?.split(",").at(-1)?.trim();
    if (last) return last;
  }
  return "unknown";
}

/**
 * Check the per-IP limit for a route. Never throws: a limiter must not
 * take the app down.
 */
export async function checkRateLimit(
  kind: RateLimitKind,
  request: Pick<Request, "headers">,
): Promise<{ ok: boolean }> {
  try {
    return { ok: limiterFor(kind).hit(getClientIp(request)) };
  } catch (err) {
    console.error("[rate-limit] limiter error — failing open:", err);
    return { ok: true };
  }
}
