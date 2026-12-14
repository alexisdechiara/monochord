// Run with: npm run test:unit   (node --test, native TypeScript)
import test from "node:test";
import assert from "node:assert/strict";
import { listenBrainzErrorKey } from "./upstream-error.ts";

test("listenBrainzErrorKey classifies upstream failures without leaking them", () => {
  assert.equal(listenBrainzErrorKey(new Error('LB 429: {"error":"rate limit"}')), "rateLimited");
  assert.equal(listenBrainzErrorKey(new Error("LB 503: down")), "unavailable");
  assert.equal(listenBrainzErrorKey(new Error("The operation timed out")), "unavailable");
  assert.equal(listenBrainzErrorKey(new Error("fetch failed")), "unreachable");
  assert.equal(listenBrainzErrorKey("nope"), "unreachable");
});
