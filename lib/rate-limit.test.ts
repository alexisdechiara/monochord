// Run with: npm run test:unit   (node --test, native TypeScript)
import test from "node:test";
import assert from "node:assert/strict";
import { createSlidingWindowLimiter, getClientIp, proxyHeaderMode } from "./rate-limit.ts";

const req = (h: Record<string, string>) => ({ headers: new Headers(h) });

test("getClientIp takes the rightmost X-Forwarded-For entry by default", () => {
  const r = req({ "x-forwarded-for": "6.6.6.6, 1.2.3.4", "x-real-ip": "9.9.9.9" });
  assert.equal(getClientIp(r, "x-forwarded-for"), "1.2.3.4");
});

test("getClientIp ignores a forged X-Real-IP unless told to trust it", () => {
  assert.equal(getClientIp(req({ "x-real-ip": "9.9.9.9" }), "x-forwarded-for"), "unknown");
  assert.equal(getClientIp(req({ "x-real-ip": "9.9.9.9" }), "x-real-ip"), "9.9.9.9");
  assert.equal(getClientIp(req({ "x-forwarded-for": "1.2.3.4" }), "none"), "unknown");
});

test("proxyHeaderMode defaults to x-forwarded-for", () => {
  assert.equal(proxyHeaderMode(undefined), "x-forwarded-for");
  assert.equal(proxyHeaderMode(" X-Real-IP "), "x-real-ip");
  assert.equal(proxyHeaderMode("none"), "none");
  assert.equal(proxyHeaderMode("bogus"), "x-forwarded-for");
});

test("sliding window allows `limit` hits per window, per key", () => {
  const l = createSlidingWindowLimiter(2, 1_000);
  assert.equal(l.hit("a", 0), true);
  assert.equal(l.hit("a", 10), true);
  assert.equal(l.hit("a", 20), false);
  assert.equal(l.hit("b", 20), true);
  assert.equal(l.hit("a", 1_005), true);
});
