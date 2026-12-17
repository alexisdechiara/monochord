// Run with: npm run test:unit   (node --test, native TypeScript)
import test from "node:test";
import assert from "node:assert/strict";
import {
  afterRecount,
  applyBackfillPage,
  backfillCursor,
  recountDue,
  RECOUNT_EVERY_MS,
  emptyHistory,
  isStale,
  listenKey,
  mergeListens,
  mergeTombstones,
  TOMBSTONE_TTL_MS,
  withInserted,
  withoutDeleted,
  parseHistoryFile,
  removeListen,
  toStoredListen,
  topUpReachedCache,
  type StoredListen,
} from "./listen-history-core.ts";

function l(ts: number, msid: string | null = `m${ts}`, track = `t${ts}`): StoredListen {
  return {
    ts,
    msid,
    track,
    artist: "A",
    release: null,
    recordingMbid: null,
    releaseMbid: null,
    releaseGroupMbid: null,
    artistMbids: [],
    durationMs: null,
    caaReleaseMbid: null,
    caaId: null,
  };
}

test("toStoredListen prefers the mapper's MBIDs and reads the MSID", () => {
  const s = toStoredListen({
    listened_at: 100,
    recording_msid: "msid-1",
    track_metadata: {
      track_name: "Song",
      artist_name: "Artist",
      release_name: "Album",
      additional_info: { recording_mbid: "sent", release_group_mbid: "rg", duration_ms: 1000 },
      mbid_mapping: { recording_mbid: "mapped", artist_mbids: ["a1"], caa_id: 42 },
    },
  });
  assert.equal(s.msid, "msid-1");
  assert.equal(s.recordingMbid, "mapped");
  assert.equal(s.releaseGroupMbid, "rg");
  assert.deepEqual(s.artistMbids, ["a1"]);
  assert.equal(s.caaId, "42");
  assert.equal(s.durationMs, 1000);
});

test("toStoredListen falls back to additional_info.recording_msid", () => {
  const s = toStoredListen({
    listened_at: 1,
    track_metadata: { track_name: "x", artist_name: "y", additional_info: { recording_msid: "m" } },
  });
  assert.equal(s.msid, "m");
  assert.equal(s.release, null);
});

test("listenKey falls back to artist + track when there is no MSID", () => {
  assert.equal(listenKey(l(5, "abc")), "5|abc");
  assert.notEqual(listenKey(l(5, null, "a")), listenKey(l(5, null, "b")));
});

test("mergeListens de-duplicates, keeps newest first, incoming wins", () => {
  const old = [l(30), l(20), l(10)];
  const updated = { ...l(20), recordingMbid: "new" };
  const merged = mergeListens(old, [l(40), updated, l(25)]);
  assert.deepEqual(merged.map((x) => x.ts), [40, 30, 25, 20, 10]);
  assert.equal(merged.find((x) => x.ts === 20)?.recordingMbid, "new");
  assert.equal(mergeListens(old, []), old);
});

test("removeListen drops only the targeted listen", () => {
  const out = removeListen([l(3), l(2, "x"), l(2, "y")], { ts: 2, msid: "x" });
  assert.deepEqual(out.map((x) => x.msid), ["m3", "y"]);
});

test("backfillCursor walks back from the oldest listen, stops when complete", () => {
  const h = { ...emptyHistory("alice"), listens: [l(50), l(20)] };
  assert.equal(backfillCursor(h), 20);
  assert.equal(backfillCursor({ ...h, complete: true }), null);
  const fresh = backfillCursor(emptyHistory("alice"));
  assert.ok(fresh !== null && fresh > Date.now() / 1000);
});

test("topUpReachedCache stops on an empty page or overlap", () => {
  assert.equal(topUpReachedCache([], 10), true);
  assert.equal(topUpReachedCache([l(30), l(20)], null), true);
  assert.equal(topUpReachedCache([l(30), l(20)], 10), false);
  assert.equal(topUpReachedCache([l(30), l(10)], 10), true);
});

test("isStale", () => {
  assert.equal(isStale(null, 1000, 10), true);
  assert.equal(isStale(995, 1000, 10), false);
  assert.equal(isStale(990, 1000, 10), true);
});

test("parseHistoryFile starts over on junk, version or user mismatch", () => {
  assert.deepEqual(parseHistoryFile("not json", "alice"), emptyHistory("alice"));
  const good = { version: 1, user: "Alice", listens: [l(1)], complete: true, syncedAt: 5 };
  const parsed = parseHistoryFile(JSON.stringify(good), "alice");
  assert.equal(parsed.complete, true);
  assert.equal(parsed.listens.length, 1);
  assert.equal(parsed.syncedAt, 5);
  assert.deepEqual(
    parseHistoryFile(JSON.stringify({ ...good, user: "bob" }), "alice"),
    emptyHistory("alice"),
  );
  assert.deepEqual(
    parseHistoryFile(JSON.stringify({ ...good, version: 2 }), "alice"),
    emptyHistory("alice"),
  );
});

test("parseSyncInterval defaults to 10 and accepts 0 to disable", async () => {
  const { parseSyncInterval } = await import("./listen-history-core.ts");
  assert.equal(parseSyncInterval(undefined), 10);
  assert.equal(parseSyncInterval(""), 10);
  assert.equal(parseSyncInterval("abc"), 10);
  assert.equal(parseSyncInterval("-3"), 10);
  assert.equal(parseSyncInterval("0"), 0);
  assert.equal(parseSyncInterval("30"), 30);
});

test("a deleted listen stays out when a top-up returns it again (M1)", () => {
  const now = 1_000_000_000_000;
  const deleted = mergeTombstones([{ ts: 2, msid: "m2", at: now }], undefined, now);
  // ListenBrainz hasn't run its deletion batch yet: the page still has it.
  const merged = mergeListens([l(3), l(1)], [l(3), l(2), l(1)]);
  assert.deepEqual(
    withoutDeleted(merged, deleted).map((x) => x.ts),
    [3, 1],
  );
});

test("mergeTombstones unions both sides and drops expired ones", () => {
  const now = 1_000_000_000_000;
  const old = { ts: 1, msid: "m1", at: now - TOMBSTONE_TTL_MS - 1 };
  const a = { ts: 2, msid: "m2", at: now - 10 };
  const b = { ts: 3, msid: "m3", at: now };
  const out = mergeTombstones([old, a], [a, b], now);
  assert.deepEqual(out.map((t) => t.ts).sort(), [2, 3]);
});

test("parseHistoryFile keeps valid tombstones only", () => {
  const raw = JSON.stringify({
    version: 1,
    user: "u",
    listens: [],
    complete: true,
    syncedAt: null,
    deleted: [{ ts: 1, msid: "x", at: 5 }, { ts: "bad" }, null],
  });
  assert.deepEqual(parseHistoryFile(raw, "u").deleted, [{ ts: 1, msid: "x", at: 5 }]);
});

test("weekly recount starts a re-walk only when ListenBrainz has more (B3)", () => {
  const now = 2_000_000_000_000;
  const file = { ...emptyHistory("u"), listens: [l(3), l(2)], complete: true };
  assert.equal(recountDue(file, now), true);
  const same = afterRecount(file, 2, now);
  assert.equal(same.rewalkFrom, null);
  assert.equal(recountDue(same, now + RECOUNT_EVERY_MS - 1), false);
  assert.equal(afterRecount(file, null, now), file);
  const more = afterRecount(file, 5, now);
  assert.equal(backfillCursor(more), Math.floor(now / 1000) + 1);
  // The re-walk moves its own cursor and stays "complete" for readers.
  const step = applyBackfillPage(more, [l(10), l(1)]);
  assert.deepEqual([step.complete, step.rewalkFrom, step.listens.length], [true, 1, 4]);
  const done = applyBackfillPage(step, []);
  assert.equal(backfillCursor(done), null);
});

test("withInserted re-adds a recent correction a sync didn't know about", () => {
  const now = 10 * TOMBSTONE_TTL_MS;
  const fix = l(50, "new", "Fixed");
  const out = withInserted([l(60), l(40)], [{ listen: fix, at: now - 1000 }], now);
  assert.deepEqual(out.map((x) => x.msid), ["m60", "new", "m40"]);
});

test("withInserted drops expired inserts", () => {
  const now = 10 * TOMBSTONE_TTL_MS;
  const out = withInserted([l(60)], [{ listen: l(50, "new"), at: now - TOMBSTONE_TTL_MS }], now);
  assert.deepEqual(out.map((x) => x.msid), ["m60"]);
});

test("a tombstoned insert stays out once withoutDeleted runs after it", () => {
  const now = 10 * TOMBSTONE_TTL_MS;
  const merged = withInserted([l(60)], [{ listen: l(50, "new"), at: now }], now);
  const out = withoutDeleted(merged, [{ ts: 50, msid: "new", at: now }]);
  assert.deepEqual(out.map((x) => x.msid), ["m60"]);
});

test("withInserted doesn't bring a placeholder back once the real copy is in", () => {
  const now = 10 * TOMBSTONE_TTL_MS;
  const placeholder = l(50, null, "Fixed");
  const out = withInserted([l(50, "real", "fixed")], [{ listen: placeholder, at: now }], now);
  assert.deepEqual(out.map((x) => x.msid), ["real"]);
});

test("mergeListens replaces a placeholder with the real listen", () => {
  const out = mergeListens([l(60), l(50, null, "Fixed")], [l(50, "real", "fixed")]);
  assert.deepEqual(out.map((x) => x.msid), ["m60", "real"]);
});

test("mergeListens keeps a different track at the same time next to a placeholder", () => {
  const out = mergeListens([l(50, null, "Fixed")], [l(50, "other", "Another")]);
  assert.equal(out.length, 2);
});
