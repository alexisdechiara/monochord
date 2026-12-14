/**
 * Map an upstream client error (ListenBrainz / MusicBrainz fetch
 * failure) to a message key in the `Errors` namespace.
 *
 * The clients throw with the raw status + response body in the message;
 * this never echoes that to the UI. Pure + dependency-free.
 */
export type ListenBrainzErrorKey = "rateLimited" | "unavailable" | "unreachable";

export function listenBrainzErrorKey(err: unknown): ListenBrainzErrorKey {
  const msg = err instanceof Error ? err.message : "";
  if (/\b429\b/.test(msg) || /rate.?limit/i.test(msg)) return "rateLimited";
  if (/\b5\d\d\b/.test(msg) || /\b(timeout|timed out|deadline|abort(?:ed)?|exceeded)\b/i.test(msg)) {
    return "unavailable";
  }
  return "unreachable";
}
