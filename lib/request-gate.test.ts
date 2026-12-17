// Run with: npm run test:unit   (node --test, native TypeScript)
import test from "node:test";
import assert from "node:assert/strict";
import { classifyRequest, type GateInput } from "./request-gate.ts";

const BROWSER = "Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0) AppleWebKit/605.1.15 Safari/605.1.15";
const base: GateInput = { ua: BROWSER, pathname: "/", isPrefetch: false, configured: true, malformed: false };
const decide = (patch: Partial<GateInput>) => classifyRequest({ ...base, ...patch });

test("scrapers are refused, Applebot-Extended included", () => {
  assert.deepEqual(decide({ ua: "Mozilla/5.0 (compatible; GPTBot/1.0)" }), { kind: "block" });
  assert.deepEqual(decide({ ua: "Applebot-Extended/1.0" }), { kind: "block" });
});

test("link previews get their own small bucket, never a free pass", () => {
  assert.deepEqual(decide({ ua: "Applebot/0.1" }), { kind: "limit", bucket: "preview" });
  assert.deepEqual(decide({ ua: "Slackbot 1.0", configured: false }), { kind: "limit", bucket: "preview" });
  assert.deepEqual(decide({ ua: "Slackbot 1.0", isPrefetch: true }), { kind: "limit", bucket: "preview" });
});

test("an instance without owner sends pages to setup, not the API", () => {
  assert.deepEqual(decide({ configured: false }), { kind: "setup" });
  assert.deepEqual(decide({ configured: false, pathname: "/api/health" }), { kind: "limit", bucket: "page" });
  assert.deepEqual(decide({ configured: false, pathname: "/setup" }), { kind: "limit", bucket: "page" });
});

test("malformed entity paths are a 404", () => {
  assert.deepEqual(decide({ malformed: true, pathname: "/artist/foo" }), { kind: "notFound" });
});

test("prefetch headers move a request to the navigation bucket, they don't skip the limit", () => {
  assert.deepEqual(decide({ isPrefetch: true }), { kind: "limit", bucket: "nav" });
  assert.deepEqual(decide({ isPrefetch: false }), { kind: "limit", bucket: "page" });
});
