// Run with: npm run test:unit   (node --test, native TypeScript)
import test from "node:test";
import assert from "node:assert/strict";
import { currentStreakDays, listeningRecords, ESTIMATED_TRACK_MS } from "./listening-records.ts";
import type { StoredListen } from "./listen-history-core.ts";

const TZ = "UTC";
const at = (iso: string) => Date.parse(iso) / 1000;
const l = (iso: string, over: Partial<StoredListen> = {}): StoredListen => ({
  ts: at(iso),
  msid: iso,
  track: "Song",
  artist: "Band",
  release: null,
  recordingMbid: null,
  releaseMbid: null,
  releaseGroupMbid: null,
  artistMbids: [],
  durationMs: 200_000,
  caaReleaseMbid: null,
  caaId: null,
  ...over,
});
/** Newest first, as the history is kept. */
const hist = (...ls: StoredListen[]) => ls.sort((a, b) => b.ts - a.ts);

test("empty history", () => {
  const r = listeningRecords([], at("2026-12-17T12:00:00Z"), TZ);
  assert.equal(r.current.days, 0);
  assert.equal(r.longest, null);
  assert.equal(r.biggestDay, null);
  assert.equal(r.artistLoop, null);
});

test("current streak counts up to today, or yesterday when today is still silent", () => {
  const h = hist(l("2026-12-14T10:00:00Z"), l("2026-12-15T10:00:00Z"), l("2026-12-16T10:00:00Z"));
  const r = listeningRecords(h, at("2026-12-17T08:00:00Z"), TZ);
  assert.deepEqual(r.current, { days: 3, from: "2026-12-14", to: "2026-12-16", today: false });
  const r2 = listeningRecords(hist(...h, l("2026-12-17T07:00:00Z")), at("2026-12-17T08:00:00Z"), TZ);
  assert.equal(r2.current.days, 4);
  assert.equal(r2.current.today, true);
  const broken = listeningRecords(h, at("2026-12-19T08:00:00Z"), TZ);
  assert.equal(broken.current.days, 0);
});

test("longest streak and busiest day", () => {
  const h = hist(
    l("2026-01-01T10:00:00Z"), l("2026-01-02T10:00:00Z"), l("2026-01-03T10:00:00Z"),
    l("2026-02-01T10:00:00Z"), l("2026-02-01T11:00:00Z"), l("2026-02-01T12:00:00Z"),
  );
  const r = listeningRecords(h, at("2026-12-17T08:00:00Z"), TZ);
  assert.deepEqual(r.longest, { days: 3, from: "2026-01-01", to: "2026-01-03" });
  assert.deepEqual(r.biggestDay, { date: "2026-02-01", count: 3 });
  assert.deepEqual(r.biggestMonth, { year: 2026, month: 2, count: 3 });
  assert.equal(r.activeDays, 4);
});

test("days follow the display time zone", () => {
  // 23:30 UTC is already the next day in Paris.
  const r = listeningRecords(hist(l("2026-06-01T23:30:00Z")), at("2026-12-17T08:00:00Z"), "Europe/Paris");
  assert.equal(r.biggestDay?.date, "2026-06-02");
});

test("longest day sums durations and flags estimates", () => {
  const h = hist(
    l("2026-03-01T10:00:00Z", { durationMs: 3_600_000 }),
    l("2026-03-01T11:00:00Z", { durationMs: null }),
    l("2026-03-02T10:00:00Z", { durationMs: 1000 }),
  );
  const r = listeningRecords(h, at("2026-12-17T08:00:00Z"), TZ);
  assert.deepEqual(r.longestDay, { date: "2026-03-01", ms: 3_600_000 + ESTIMATED_TRACK_MS, estimated: true });
});

test("loops: same artist or track back to back, broken by another or a long pause", () => {
  const h = hist(
    l("2026-04-01T10:00:00Z", { artist: "A", track: "x" }),
    l("2026-04-01T10:04:00Z", { artist: "A", track: "x" }),
    l("2026-04-01T10:08:00Z", { artist: "A", track: "x" }),
    l("2026-04-01T10:12:00Z", { artist: "A", track: "y" }),
    l("2026-04-01T10:16:00Z", { artist: "B", track: "z" }),
    // Same artist again but two hours later: a new run.
    l("2026-04-01T12:16:00Z", { artist: "B", track: "z" }),
  );
  const r = listeningRecords(h, at("2026-12-17T08:00:00Z"), TZ);
  assert.equal(r.artistLoop?.count, 4);
  assert.equal(r.artistLoop?.artist, "A");
  assert.equal(r.trackLoop?.count, 3);
  assert.equal(r.trackLoop?.track, "x");
  assert.equal(r.trackLoop?.date, "2026-04-01");
});

test("artists match across MBID and name only via the first MBID", () => {
  const h = hist(
    l("2026-05-01T10:00:00Z", { artist: "Pomme", artistMbids: ["m1"] }),
    l("2026-05-01T10:03:00Z", { artist: "Pomme", artistMbids: ["m1"], track: "Other" }),
  );
  const r = listeningRecords(h, at("2026-12-17T08:00:00Z"), TZ);
  assert.equal(r.artistLoop?.count, 2);
  assert.equal(r.artistLoop?.artistMbid, "m1");
  assert.equal(r.trackLoop, null);
});

test("currentStreakDays agrees with the records card", () => {
  const h = hist(
    l("2026-12-01T10:00:00Z"),
    l("2026-12-14T10:00:00Z"), l("2026-12-15T10:00:00Z"), l("2026-12-15T12:00:00Z"), l("2026-12-16T10:00:00Z"),
  );
  for (const now of ["2026-12-16T20:00:00Z", "2026-12-17T08:00:00Z", "2026-12-19T08:00:00Z"]) {
    assert.equal(currentStreakDays(h, at(now), TZ), listeningRecords(h, at(now), TZ).current.days, now);
  }
  assert.equal(currentStreakDays(h, at("2026-12-17T08:00:00Z"), TZ), 3);
  assert.equal(currentStreakDays([], at("2026-12-17T08:00:00Z"), TZ), 0);
});
