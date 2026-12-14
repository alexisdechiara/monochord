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

export type RateLimitKind = "cover" | "image" | "page" | "lookup" | "auth";

const LIMITS: Record<RateLimitKind, { limit: number; windowMs: number }> = {
  // Cover and photo lookups are cached on disk (lib/lookup-cache.ts), so
  // these mostly guard the uncached path. A profile page shows ~30
  // avatars and covers; 60 a minute starved normal browsing.
  cover: { limit: 240, windowMs: 60_000 },
  image: { limit: 240, windowMs: 60_000 },
  // A page load fires the page + RSC prefetches + lazy API calls.
  page: { limit: 600, windowMs: 60_000 },
  // Lookup routes run a MusicBrainz search on a cache miss.
  lookup: { limit: 30, windowMs: 60_000 },
  // Token sign-in and setup: each attempt asks ListenBrainz to check a
  // token, so guessing is slow and can't flood ListenBrainz.
  auth: { limit: 10, windowMs: 60_000 },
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

/**
 * Client-IP extraction for rate-limit keying. Behind the Dokploy /
 * Traefik reverse proxy, `x-real-ip` is set by the proxy; fall back to
 * the rightmost `X-Forwarded-For` entry (the closest trusted hop),
 * never the leftmost one, which the client controls.
 */
export function getClientIp(request: Pick<Request, "headers">): string {
  const realIp = request.headers.get("x-real-ip");
  if (realIp) return realIp.trim();
  const fwd = request.headers.get("x-forwarded-for");
  if (fwd) {
    const parts = fwd.split(",");
    const last = parts[parts.length - 1]?.trim();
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
