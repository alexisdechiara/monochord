/**
 * Outcome of one ListenBrainz statistics call, as the UI sees it.
 * Pure and client-safe: server fetchers (`lib/lb-stats.ts`) build it,
 * card components render it.
 *
 * ListenBrainz computes user stats in batches. Until it has, it answers
 * 204 (or an empty list), which we show as "still computing" rather
 * than an unexplained empty chart.
 */
import { listenBrainzErrorKey, type ListenBrainzErrorKey } from "./upstream-error.ts";

export type StatResult<T> =
  | {
      status: "ok";
      data: T;
      /** When ListenBrainz computed these stats (unix seconds), if it says. */
      lastUpdated: number | null;
    }
  /** 204 or no rows yet: ListenBrainz hasn't computed this stat. */
  | { status: "pending" }
  /** ListenBrainz has nothing for this period (e.g. a year with no Year in Music). */
  | { status: "none" }
  | { status: "error"; error: ListenBrainzErrorKey };

/** Minimal error shape this module reads (ListenBrainzError carries `status`). */
interface StatusError {
  status?: unknown;
}

function statusOf(err: unknown): number | null {
  const s = (err as StatusError | null)?.status;
  return typeof s === "number" ? s : null;
}

/**
 * Turn a fetched payload into a result. `isEmpty` decides when the data
 * means "not computed yet" (empty list, empty object).
 */
export function statOk<T>(
  data: T,
  lastUpdated: number | null | undefined,
  isEmpty: (data: T) => boolean = defaultIsEmpty,
): StatResult<T> {
  if (isEmpty(data)) return { status: "pending" };
  return { status: "ok", data, lastUpdated: lastUpdated ?? null };
}

/** Map a thrown fetch error to a result; `notFound` handles 404s. */
export function statFromError<T>(
  err: unknown,
  opts: { notFound?: "none" | "error" } = {},
): StatResult<T> {
  const status = statusOf(err);
  if (status === 204) return { status: "pending" };
  if (status === 404 && opts.notFound === "none") return { status: "none" };
  return { status: "error", error: listenBrainzErrorKey(err) };
}

export function defaultIsEmpty(data: unknown): boolean {
  if (data == null) return true;
  if (Array.isArray(data)) return data.length === 0;
  if (typeof data === "object") {
    const values = Object.values(data as Record<string, unknown>);
    return values.length === 0 || values.every((v) => Array.isArray(v) && v.length === 0);
  }
  return false;
}

/**
 * Whether a card built on this result has something to show: data, or
 * an error the visitor can retry. "Not computed yet" and "nothing for
 * the period" hide the card on the overview instead of an empty shell.
 */
export function hasStats<T>(result: StatResult<T>): boolean {
  return result.status === "ok" || result.status === "error";
}
