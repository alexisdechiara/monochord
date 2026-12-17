/**
 * Instance-wide budget for the MusicBrainz half of the header search.
 * Every catalog search takes a place in the single MusicBrainz queue
 * (1 request/s for the whole instance), so searches are refused, and
 * only the owner's own artists answered, when the queue is already busy
 * or when too many searches ran in the last minute. Artist and album
 * pages keep their share of MusicBrainz.
 */
import { createSlidingWindowLimiter } from "./rate-limit.ts";

/** Waiting calls past which the catalog search steps aside. */
export const MAX_QUEUE_FOR_SEARCH = 10;
/** Catalog searches per minute, all visitors together. */
export const CATALOG_SEARCHES_PER_MINUTE = 20;

export function createCatalogBudget(limit = CATALOG_SEARCHES_PER_MINUTE, windowMs = 60_000) {
  const window = createSlidingWindowLimiter(limit, windowMs);
  return function mayQueryCatalog(queueDepth: number, now = Date.now()): boolean {
    if (queueDepth >= MAX_QUEUE_FOR_SEARCH) return false;
    return window.hit("instance", now);
  };
}

/** The instance's budget (module state: one process, one queue). */
export const mayQueryCatalog = createCatalogBudget();
