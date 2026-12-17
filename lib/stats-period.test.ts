// Run with: npm run test:unit   (node --test, native TypeScript)
import test from "node:test";
import assert from "node:assert/strict";
import {
  bucketize, granularityOf, historyRace, newcomers, parsePeriod, periodWindow, weekHourGrid,
} from "./stats-period.ts";
import type { StoredListen } from "./listen-history-core.ts";
import { unifyIdentities } from "./listen-identity.ts";

const TZ = "Europe/Paris";
const NOW = Math.floor(Date.parse("2026-12-17T12:00:00Z") / 1000);
const at = (iso: string) => Math.floor(Date.parse(iso) / 1000);
function l(iso: string, artist = "A", mbid?: string): StoredListen {
  return {
    ts: at(iso), msid: iso + artist, track: "t", artist, release: null,
    recordingMbid: null, releaseMbid: null, releaseGroupMbid: null,
    artistMbids: mbid ? [mbid] : [], durationMs: null, caaReleaseMbid: null, caaId: null,
  };
}

test("unknown or missing period falls back to this year; old ?range= values still parse", () => {
  assert.equal(parsePeriod(undefined), "this_year");
  assert.equal(parsePeriod("nope"), "this_year");
  assert.equal(parsePeriod("month"), "month");
  assert.equal(parsePeriod("12m"), "12m");
});

test("12 months = this month and the 11 before, local midnight", () => {
  const w = periodWindow("12m", NOW, TZ, at("2010-01-01T00:00:00Z"));
  assert.equal(w.start, at("2025-12-31T23:00:00Z")); // 1 Jan 2026 00:00 in Paris
  assert.equal(w.prevStart, at("2024-12-31T23:00:00Z"));
  assert.equal(w.hasPrevious, true);
});

test("no previous period when the history starts inside it", () => {
  const w = periodWindow("this_year", NOW, TZ, at("2025-06-01T00:00:00Z"));
  assert.equal(w.hasPrevious, false);
});

test("all time starts at the oldest listen", () => {
  const w = periodWindow("all_time", NOW, TZ, at("2019-03-04T10:00:00Z"));
  assert.equal(w.start, at("2019-03-04T10:00:00Z"));
});

test("granularity", () => {
  assert.equal(granularityOf(0, 31 * 86400), "day");
  assert.equal(granularityOf(0, 365 * 86400), "month");
  assert.equal(granularityOf(0, 8 * 365 * 86400), "year");
});

test("month buckets count every listen of the window once, in local time", () => {
  const w = periodWindow("this_year", NOW, TZ, null);
  const listens = [
    l("2026-12-16T10:00:00Z"), l("2026-01-31T23:30:00Z"), // 1 Feb in Paris
    l("2025-12-31T23:30:00Z"), // 1 Jan 2026 in Paris
  ];
  const b = bucketize(listens, w.start, w.end, TZ);
  assert.equal(b.length, 12);
  assert.equal(b[0].count, 1);
  assert.equal(b[1].count, 1);
  assert.equal(b[11].count, 1);
  assert.equal(b.reduce((n, x) => n + x.count, 0), 3);
});

test("week-hour grid uses the display time zone", () => {
  const g = weekHourGrid([l("2026-12-14T23:30:00Z")], TZ); // Tue 00:30 in Paris
  assert.equal(g.Tuesday[0].listen_count, 1);
  assert.equal(g.Monday[23].listen_count, 0);
});

test("race merges an artist with and without MBID", () => {
  const w = periodWindow("this_month", NOW, TZ, null);
  const listens = [l("2026-12-10T10:00:00Z", "Pomme", "p"), l("2026-12-02T10:00:00Z", "pomme"), l("2026-12-03T10:00:00Z", "B")];
  const r = historyRace(unifyIdentities(listens), w.start, w.end, TZ);
  assert.equal(r.series[0].name, "Pomme");
  assert.equal(r.series[0].mbid, "p");
  assert.equal(r.series[0].values.at(-1), 2);
  assert.deepEqual(r.leader, { name: "Pomme", mbid: "p", gap: 1 });
});

test("newcomers are artists first heard in the window", () => {
  const listens = [
    l("2026-12-10T10:00:00Z", "New"), l("2026-12-11T10:00:00Z", "New"),
    l("2026-12-10T10:00:00Z", "Old"), l("2025-02-01T10:00:00Z", "old"),
  ];
  const w = periodWindow("this_month", NOW, TZ, null);
  assert.deepEqual(newcomers(listens, w.start, w.end), [{ name: "New", mbid: null, count: 2 }]);
});
