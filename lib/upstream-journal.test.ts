// Run with: npm run test:unit   (node --test, native TypeScript)
import test from "node:test";
import assert from "node:assert/strict";
import type { UpstreamFailure } from "./upstream-failure.ts";
import {
  createUpstreamJournal,
  isDetailedFailure,
  JOURNAL_KEEP_MS,
  publicFailures,
  RECENT_FAILURE_MS,
  statusView,
  STATUS_WINDOW_MS,
  upstreamState,
} from "./upstream-journal.ts";

const T0 = 1_800_000_000_000;

function failure(over: Partial<UpstreamFailure> = {}): UpstreamFailure {
  return {
    service: "listenbrainz",
    kind: "network",
    status: null,
    code: "ETIMEDOUT",
    endpoint: "GET /user/someone/playing-now",
    detail: "fetch failed: connect ETIMEDOUT 142.132.241.153:443",
    attempts: 2,
    at: T0,
    ...over,
  };
}

test("the same failure repeating is one entry with a count, newest first", () => {
  const journal = createUpstreamJournal();
  journal.failure(failure());
  journal.failure(failure({ endpoint: "GET /user/someone/listens", at: T0 + 1000 }));
  journal.failure(failure({ at: T0 + 2000, detail: "fetch failed: connect ETIMEDOUT again", attempts: 1 }));
  const snap = journal.snapshot("listenbrainz", T0 + 3000);
  assert.equal(snap.entries.length, 2);
  assert.deepEqual(
    snap.entries.map((e) => [e.endpoint, e.count, e.firstAt, e.at]),
    [
      ["GET /user/someone/playing-now", 2, T0, T0 + 2000],
      ["GET /user/someone/listens", 1, T0 + 1000, T0 + 1000],
    ],
  );
  // The latest technical line wins.
  assert.equal(snap.entries[0].detail, "fetch failed: connect ETIMEDOUT again");
  assert.equal(snap.entries[0].attempts, 1);
  assert.equal(snap.lastFailureAt, T0 + 2000);
  assert.equal(snap.lastSuccessAt, null);
});

test("a different status or code is a different entry", () => {
  const journal = createUpstreamJournal();
  journal.failure(failure({ kind: "server", status: 500, code: null }));
  journal.failure(failure({ kind: "server", status: 502, code: null, at: T0 + 1 }));
  journal.failure(failure({ code: "ENOTFOUND", at: T0 + 2 }));
  assert.equal(journal.snapshot("listenbrainz", T0 + 3).entries.length, 3);
});

test("old entries are forgotten and the list is capped", () => {
  const journal = createUpstreamJournal();
  journal.failure(failure({ endpoint: "GET /old" }));
  for (let i = 0; i < 80; i++) {
    journal.failure(failure({ endpoint: `GET /e/${i}`, at: T0 + JOURNAL_KEEP_MS - 500 + i }));
  }
  const snap = journal.snapshot("listenbrainz", T0 + JOURNAL_KEEP_MS + 1);
  assert.equal(snap.entries.length, 60);
  assert.ok(!snap.entries.some((e) => e.endpoint === "GET /old"));
  assert.equal(snap.entries[0].endpoint, "GET /e/79");
});

test("state: ok, then down, then unstable once a call is answered, then ok again", () => {
  const journal = createUpstreamJournal();
  assert.equal(upstreamState(journal.snapshot("listenbrainz", T0), T0), "ok");
  journal.success("listenbrainz", T0);
  journal.failure(failure({ at: T0 + 1000 }));
  assert.equal(upstreamState(journal.snapshot("listenbrainz", T0 + 2000), T0 + 2000), "down");
  journal.success("listenbrainz", T0 + 5000);
  assert.equal(upstreamState(journal.snapshot("listenbrainz", T0 + 6000), T0 + 6000), "unstable");
  const later = T0 + 1000 + RECENT_FAILURE_MS + 1;
  assert.equal(upstreamState(journal.snapshot("listenbrainz", later), later), "ok");
});

test("skipped calls are counted until the service answers again", () => {
  const journal = createUpstreamJournal();
  journal.failure(failure());
  journal.skipped("listenbrainz");
  journal.skipped("listenbrainz");
  assert.equal(journal.snapshot("listenbrainz", T0).skipped, 2);
  journal.success("listenbrainz", T0 + 1);
  assert.equal(journal.snapshot("listenbrainz", T0 + 2).skipped, 0);
});

test("visitors get the reason only: no endpoint, code or technical line", () => {
  const journal = createUpstreamJournal();
  journal.failure(failure());
  journal.failure(failure({ endpoint: "GET /user/someone/listens", at: T0 + 10 }));
  journal.failure(failure({ kind: "server", status: 500, code: null, detail: "HTTP 500: boom", at: T0 + 5 }));
  const snap = journal.snapshot("listenbrainz", T0 + 20);

  assert.deepEqual(publicFailures(snap.entries), [
    { kind: "network", status: null, at: T0 + 10, firstAt: T0, count: 2 },
    { kind: "server", status: 500, at: T0 + 5, firstAt: T0 + 5, count: 1 },
  ]);

  const visitor = statusView(snap, T0 + 20, { detailed: false });
  assert.equal(visitor.detailed, false);
  assert.equal(visitor.state, "down");
  const leaked = JSON.stringify(visitor);
  for (const secret of ["ETIMEDOUT", "142.132.241.153", "/user/someone", "boom", "attempts"]) {
    assert.ok(!leaked.includes(secret), `visitor view leaks ${secret}`);
  }
  assert.ok(visitor.failures.every((f) => !isDetailedFailure(f)));

  const owner = statusView(snap, T0 + 20, { detailed: true });
  assert.equal(owner.failures.length, 3);
  assert.ok(owner.failures.every(isDetailedFailure));
  assert.ok(JSON.stringify(owner).includes("142.132.241.153"));
});

test("the dialog only looks an hour back", () => {
  const journal = createUpstreamJournal();
  journal.failure(failure());
  const now = T0 + STATUS_WINDOW_MS + 1;
  const view = statusView(journal.snapshot("listenbrainz", now), now, { detailed: true });
  assert.deepEqual(view.failures, []);
  assert.equal(view.state, "ok");
  assert.equal(view.lastFailureAt, T0);
});

test("a refused request is listed but doesn't make the service look down", () => {
  const journal = createUpstreamJournal();
  journal.failure(
    failure({ kind: "rejected", status: 400, code: null, endpoint: "POST /submit-listens", detail: "HTTP 400: bad payload" }),
  );
  const snap = journal.snapshot("listenbrainz", T0 + 1000);
  assert.equal(snap.entries.length, 1);
  assert.equal(snap.lastFailureAt, null);
  assert.equal(snap.lastSuccessAt, T0);
  assert.equal(upstreamState(snap, T0 + 1000), "ok");
});
