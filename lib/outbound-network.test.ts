// Run with: npm run test:unit   (node --test, native TypeScript)
import test from "node:test";
import assert from "node:assert/strict";
import dns from "node:dns";
import net from "node:net";
import { CONNECT_ATTEMPT_TIMEOUT_MS, tuneOutboundConnections } from "./outbound-network.ts";

function restoring(fn: () => void) {
  const timeout = net.getDefaultAutoSelectFamilyAttemptTimeout();
  const order = dns.getDefaultResultOrder();
  try {
    fn();
  } finally {
    net.setDefaultAutoSelectFamilyAttemptTimeout(timeout);
    dns.setDefaultResultOrder(order);
  }
}

test("gives each address seconds to connect instead of Node's 250 ms, IPv4 first", () => {
  restoring(() => {
    net.setDefaultAutoSelectFamilyAttemptTimeout(250);
    dns.setDefaultResultOrder("verbatim");
    const tuned = tuneOutboundConnections();
    assert.deepEqual(tuned, { attemptTimeoutMs: CONNECT_ATTEMPT_TIMEOUT_MS, ipv4First: true });
    assert.equal(net.getDefaultAutoSelectFamilyAttemptTimeout(), CONNECT_ATTEMPT_TIMEOUT_MS);
    assert.equal(dns.getDefaultResultOrder(), "ipv4first");
    // Enough for the SYN retransmissions at 1 s and 3 s, under our 8-10 s fetch timeouts.
    assert.ok(CONNECT_ATTEMPT_TIMEOUT_MS > 3000 && CONNECT_ATTEMPT_TIMEOUT_MS < 8000);
  });
});

test("keeps a longer attempt timeout chosen by the operator", () => {
  restoring(() => {
    net.setDefaultAutoSelectFamilyAttemptTimeout(CONNECT_ATTEMPT_TIMEOUT_MS + 2000);
    assert.equal(tuneOutboundConnections().attemptTimeoutMs, CONNECT_ATTEMPT_TIMEOUT_MS + 2000);
  });
});
