// Run with: npm run test:unit   (node --test, native TypeScript)
import test from "node:test";
import assert from "node:assert/strict";
import {
  groupFailures,
  parseUpstreamStatus,
  statusAsText,
  type UpstreamStatusPayload,
} from "./upstream-status-payload.ts";
import type { JournalEntry } from "./upstream-journal.ts";

const payload: UpstreamStatusPayload = {
  now: Date.UTC(2026, 11, 21, 17, 5, 0),
  listenbrainz: {
    state: "down",
    lastSuccessAt: Date.UTC(2026, 11, 21, 17, 0, 0),
    lastFailureAt: Date.UTC(2026, 11, 21, 17, 4, 0),
    skipped: 3,
    detailed: true,
    failures: [
      {
        service: "listenbrainz",
        kind: "network",
        status: null,
        code: "ETIMEDOUT",
        endpoint: "GET /1/user/someone/listens",
        detail: "fetch failed: connect ETIMEDOUT 192.0.2.1:443",
        attempts: 2,
        at: Date.UTC(2026, 11, 21, 17, 4, 0),
        firstAt: Date.UTC(2026, 11, 21, 17, 1, 0),
        count: 4,
      },
      { kind: "server", status: 500, at: Date.UTC(2026, 11, 21, 17, 2, 0), firstAt: 0, count: 1 },
    ],
  },
};

test("parseUpstreamStatus accepts the route's answer and nothing else", () => {
  assert.equal(parseUpstreamStatus(JSON.parse(JSON.stringify(payload)))?.listenbrainz.state, "down");
  assert.equal(parseUpstreamStatus(null), null);
  assert.equal(parseUpstreamStatus("<!DOCTYPE html>"), null);
  assert.equal(parseUpstreamStatus({ now: 1 }), null);
  assert.equal(parseUpstreamStatus({ now: 1, listenbrainz: { state: "ok" } }), null);
  assert.equal(parseUpstreamStatus({ now: "1", listenbrainz: { state: "ok", failures: [] } }), null);
});

test("statusAsText lists the technical lines, and only those", () => {
  const text = statusAsText(payload);
  assert.deepEqual(text.split("\n"), [
    "ListenBrainz: down (checked 2026-12-21T17:05:00.000Z)",
    "last good answer: 2026-12-21T17:00:00.000Z",
    "calls not sent while paused: 3",
    "",
    "2026-12-21T17:04:00.000Z  x4  GET /1/user/someone/listens  (network ETIMEDOUT; attempts: 2)",
    "fetch failed: connect ETIMEDOUT 192.0.2.1:443",
  ]);
});

test("statusAsText says when nothing ever answered", () => {
  const text = statusAsText({
    now: 0,
    listenbrainz: { ...payload.listenbrainz, lastSuccessAt: null, skipped: 0, failures: [] },
  });
  assert.equal(
    text,
    "ListenBrainz: down (checked 1970-01-01T00:00:00.000Z)\nlast good answer: none since the server started",
  );
});

test("groupFailures says each reason once, latest first, with its calls", () => {
  const call = (over: Partial<JournalEntry>): JournalEntry => ({
    service: "listenbrainz",
    kind: "network",
    status: null,
    code: "ETIMEDOUT",
    endpoint: "GET /1/a",
    detail: "fetch failed",
    attempts: 2,
    at: 10,
    firstAt: 1,
    count: 1,
    ...over,
  });
  const groups = groupFailures([
    call({ endpoint: "GET /1/a", at: 10, count: 2 }),
    call({ endpoint: "GET /1/b", at: 30, count: 3 }),
    call({ kind: "server", status: 500, code: null, endpoint: "GET /1/c", at: 40 }),
    call({ kind: "server", status: 502, code: null, endpoint: "GET /1/c", at: 20 }),
  ]);
  assert.deepEqual(
    groups.map((g) => [g.kind, g.status, g.count, g.at, g.calls.map((c) => c.endpoint)]),
    [
      ["server", 500, 1, 40, ["GET /1/c"]],
      ["network", null, 5, 30, ["GET /1/b", "GET /1/a"]],
      ["server", 502, 1, 20, ["GET /1/c"]],
    ],
  );
  // Calls held back by the rate limit are the same news as the 429 itself.
  const limited = groupFailures([
    call({ kind: "rateLimited", status: null, code: null, endpoint: "GET /1/a", at: 50, attempts: 0 }),
    call({ kind: "rateLimited", status: 429, code: null, endpoint: "GET /1/b", at: 45, count: 2 }),
  ]);
  assert.deepEqual(
    limited.map((g) => [g.kind, g.status, g.count, g.calls.length]),
    [["rateLimited", 429, 3, 2]],
  );
  // A visitor's view has no technical lines to list.
  assert.deepEqual(groupFailures([{ kind: "timeout", status: null, at: 5, firstAt: 1, count: 4 }]), [
    { kind: "timeout", status: null, count: 4, at: 5, calls: [] },
  ]);
});
