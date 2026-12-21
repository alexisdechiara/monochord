// Run with: npm run test:unit   (node --test, native TypeScript)
import test from "node:test";
import assert from "node:assert/strict";
import {
  commonReason,
  LISTENBRAINZ_ERROR_KEYS,
  listenBrainzDigest,
  listenBrainzErrorKey,
  reasonForKind,
  reasonFromDigest,
} from "./upstream-error.ts";
import type { UpstreamFailure, UpstreamFailureKind } from "./upstream-failure.ts";

test("listenBrainzErrorKey classifies upstream failures without leaking them", () => {
  assert.equal(listenBrainzErrorKey(new Error('LB 429: {"error":"rate limit"}')), "rateLimited");
  assert.equal(listenBrainzErrorKey(new Error("LB 503: down")), "unavailable");
  assert.equal(listenBrainzErrorKey(new Error("The operation timed out")), "unavailable");
  assert.equal(listenBrainzErrorKey(new Error("fetch failed")), "unreachable");
  assert.equal(listenBrainzErrorKey("nope"), "unreachable");
});

function errorWith(kind: UpstreamFailureKind, status: number | null = null): Error {
  const failure: UpstreamFailure = {
    service: "listenbrainz",
    kind,
    status,
    code: null,
    endpoint: "GET /user/x/listens",
    // Deliberately misleading: the reason must come from `kind`, not from this text.
    detail: "HTTP 429 rate limit timed out",
    attempts: 1,
    at: 0,
  };
  return Object.assign(new Error(failure.detail), { failure });
}

test("the failure an error carries wins over what its message looks like", () => {
  assert.equal(listenBrainzErrorKey(errorWith("network")), "unreachable");
  assert.equal(listenBrainzErrorKey(errorWith("timeout")), "timeout");
  assert.equal(listenBrainzErrorKey(errorWith("server", 500)), "unavailable");
  assert.equal(listenBrainzErrorKey(errorWith("rateLimited", 429)), "rateLimited");
  assert.equal(listenBrainzErrorKey(errorWith("invalid", 200)), "invalid");
  assert.equal(listenBrainzErrorKey(errorWith("rejected", 400)), "rejected");
});

test("every failure kind has a reason, and every reason is listed once", () => {
  const kinds: UpstreamFailureKind[] = ["network", "timeout", "rateLimited", "server", "invalid", "rejected"];
  const reasons = kinds.map(reasonForKind);
  assert.deepEqual([...reasons].sort(), [...LISTENBRAINZ_ERROR_KEYS].sort());
  assert.equal(new Set(LISTENBRAINZ_ERROR_KEYS).size, LISTENBRAINZ_ERROR_KEYS.length);
});

test("commonReason only names a reason every failure shares", () => {
  assert.equal(commonReason(["timeout", "timeout"]), "timeout");
  assert.equal(commonReason(["timeout", "unreachable"]), null);
  assert.equal(commonReason([]), null);
});

test("the reason survives the error boundary through the digest", () => {
  for (const reason of LISTENBRAINZ_ERROR_KEYS) {
    assert.equal(reasonFromDigest(listenBrainzDigest(reason)), reason);
  }
  assert.equal(listenBrainzDigest("rateLimited"), "LB_RATE_LIMITED");
  assert.equal(reasonFromDigest("MB_RATE_LIMITED"), null);
  assert.equal(reasonFromDigest("LB_SOMETHING_ELSE"), null);
  assert.equal(reasonFromDigest("1234567890"), null);
  assert.equal(reasonFromDigest(undefined), null);
});
