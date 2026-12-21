/**
 * Process-wide settings for outbound connections, applied once at
 * startup from `instrumentation.ts`.
 *
 * Why: Node (20+) connects to a host that has both an IPv4 and an IPv6
 * address with "Happy Eyeballs" (`autoSelectFamily`). Each address gets
 * 250 ms to connect; past that the attempt is cancelled and the next
 * address is tried. In a Docker container on Alpine the resolver always
 * returns the AAAA record (musl only checks that `::1` exists), but the
 * container has no IPv6 route, so "the next address" fails at once.
 * The net effect: any IPv4 handshake slower than 250 ms (a dropped SYN,
 * a busy gateway) ends as
 *
 *   TypeError: fetch failed
 *     cause: AggregateError [ETIMEDOUT <ipv4>:443, ENETUNREACH <ipv6>:443]
 *
 * even though the server would have answered a moment later. This is
 * what made ListenBrainz look down for most calls on some afternoons.
 *
 * The fix is to give each attempt a few seconds (enough for the two
 * SYN retransmissions at 1 s and 3 s) and to try IPv4 first, so a host
 * whose IPv6 is listed first but broken doesn't pay that wait on every
 * new connection. Our own fetch timeouts (8–10 s) still bound the call.
 *
 * Node-only, no `server-only`: unit-tested.
 */
import dns from "node:dns";
import net from "node:net";

/** How long one address may take to connect before the next is tried. */
export const CONNECT_ATTEMPT_TIMEOUT_MS = 4000;

export interface OutboundTuning {
  /** The attempt timeout now in force, or null when this Node can't set it. */
  attemptTimeoutMs: number | null;
  ipv4First: boolean;
}

export function tuneOutboundConnections(): OutboundTuning {
  let attemptTimeoutMs: number | null = null;
  try {
    // A larger value set by the operator (NODE_OPTIONS
    // --network-family-autoselection-attempt-timeout) is kept.
    const current = net.getDefaultAutoSelectFamilyAttemptTimeout();
    if (current < CONNECT_ATTEMPT_TIMEOUT_MS) {
      net.setDefaultAutoSelectFamilyAttemptTimeout(CONNECT_ATTEMPT_TIMEOUT_MS);
    }
    attemptTimeoutMs = net.getDefaultAutoSelectFamilyAttemptTimeout();
  } catch {
    // Older Node: nothing to tune.
  }
  let ipv4First = false;
  try {
    dns.setDefaultResultOrder("ipv4first");
    ipv4First = true;
  } catch {
    // Same.
  }
  return { attemptTimeoutMs, ipv4First };
}
