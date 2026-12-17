import "server-only";

import { AsyncLocalStorage } from "node:async_hooks";
import type { Lane } from "@/lib/rate-queue";

/**
 * Marks work done for nobody in particular (warming caches): rate-limited
 * clients put its calls in their background lane, behind every call made
 * for a visitor.
 */
const store = new AsyncLocalStorage<Lane>();

export function inBackground<T>(fn: () => Promise<T>): Promise<T> {
  return store.run("background", fn);
}

export function currentLane(): Lane {
  return store.getStore() ?? "foreground";
}
