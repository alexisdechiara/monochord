/**
 * Why a call to ListenBrainz failed, as an id the interface can show:
 * a message key in the `Errors` and `Upstream` namespaces.
 *
 * The clients throw with the raw status and response body in the
 * message; this never echoes that. The reason comes from the failure
 * the error carries (`lib/upstream-failure.ts`); errors without one
 * (older code paths, other libraries) fall back to reading the message.
 *
 * Pure and client-safe.
 */
import { failureOf, type UpstreamFailureKind } from "./upstream-failure.ts";

export type ListenBrainzErrorKey =
  /** HTTP 429: ListenBrainz asks us to slow down. */
  | "rateLimited"
  /** HTTP 5xx: ListenBrainz answered with an error of its own. */
  | "unavailable"
  /** No connection: DNS, network, TLS. */
  | "unreachable"
  /** Connected, but no answer within our deadline. */
  | "timeout"
  /** An answer we can't read: a web page instead of data, an unexpected shape. */
  | "invalid"
  /** ListenBrainz refused the request (another HTTP 4xx). */
  | "rejected";

export const LISTENBRAINZ_ERROR_KEYS: readonly ListenBrainzErrorKey[] = [
  "unreachable",
  "timeout",
  "unavailable",
  "rateLimited",
  "invalid",
  "rejected",
];

const BY_KIND: Record<UpstreamFailureKind, ListenBrainzErrorKey> = {
  network: "unreachable",
  timeout: "timeout",
  rateLimited: "rateLimited",
  server: "unavailable",
  invalid: "invalid",
  rejected: "rejected",
};

/** For values that crossed the network: is this one of our reasons? */
export function isListenBrainzErrorKey(value: unknown): value is ListenBrainzErrorKey {
  return typeof value === "string" && (LISTENBRAINZ_ERROR_KEYS as readonly string[]).includes(value);
}

/** The reason shown for a failure kind. */
export function reasonForKind(kind: UpstreamFailureKind): ListenBrainzErrorKey {
  return BY_KIND[kind] ?? "unreachable";
}

export function listenBrainzErrorKey(err: unknown): ListenBrainzErrorKey {
  const failure = failureOf(err);
  if (failure) return reasonForKind(failure.kind);
  const msg = err instanceof Error ? err.message : "";
  if (/\b429\b/.test(msg) || /rate.?limit/i.test(msg)) return "rateLimited";
  if (/\b5\d\d\b/.test(msg) || /\b(timeout|timed out|deadline|abort(?:ed)?|exceeded)\b/i.test(msg)) {
    return "unavailable";
  }
  return "unreachable";
}

/** One reason for several failures: theirs when they agree, else `null` ("several things"). */
export function commonReason(
  reasons: readonly ListenBrainzErrorKey[],
): ListenBrainzErrorKey | null {
  const distinct = new Set(reasons);
  return distinct.size === 1 ? reasons[0] : null;
}

// ─── Across the server → client error boundary ──────────────────────
//
// In production Next.js replaces a thrown error's message with a
// generic one; only `digest` survives. The client error page reads the
// reason back from it.

const DIGEST_PREFIX = "LB_";
const DIGESTS: Record<ListenBrainzErrorKey, string> = {
  // Kept from before this file knew more reasons: the error page and
  // older deployments know this one.
  rateLimited: "LB_RATE_LIMITED",
  unavailable: "LB_UNAVAILABLE",
  unreachable: "LB_UNREACHABLE",
  timeout: "LB_TIMEOUT",
  invalid: "LB_INVALID",
  rejected: "LB_REJECTED",
};

export function listenBrainzDigest(reason: ListenBrainzErrorKey): string {
  return DIGESTS[reason];
}

/** The reason a ListenBrainz error page was thrown for, or null for any other error. */
export function reasonFromDigest(digest: string | undefined | null): ListenBrainzErrorKey | null {
  if (!digest || !digest.startsWith(DIGEST_PREFIX)) return null;
  const found = (Object.entries(DIGESTS) as Array<[ListenBrainzErrorKey, string]>).find(
    ([, value]) => value === digest,
  );
  return found ? found[0] : null;
}
