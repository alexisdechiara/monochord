// Run with: npm run test:unit   (node --test, native TypeScript)
import test from "node:test";
import assert from "node:assert/strict";
import {
  fadingArtists,
  hourHistogram,
  listensBetween,
  localMidnight,
  statWindow,
} from "./stats-history.ts";
import { alpha3ToAlpha2, countryName } from "./country-codes.ts";
import type { StoredListen } from "./listen-history-core.ts";

const TZ = "Europe/Paris";
const at = (iso: string) => Math.floor(Date.parse(iso) / 1000);

function l(iso: string, artist: string): StoredListen {
  const ts = at(iso);
  return {
    ts,
    msid: `m${ts}`,
    track: "t",
    artist,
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

test("localMidnight follows the zone, DST included", () => {
  assert.equal(localMidnight({ y: 2026, m: 12, d: 14 }, TZ), at("2026-12-13T23:00:00Z"));
  assert.equal(localMidnight({ y: 2026, m: 7, d: 1 }, TZ), at("2026-06-30T22:00:00Z"));
});

// Monday 14 December 2026, 17:00 in Paris.
const now = at("2026-12-14T16:00:00Z");

test("statWindow: this week starts on Monday", () => {
  const w = statWindow("this_week", now, TZ);
  assert.equal(w.start, at("2026-12-13T23:00:00Z"));
  assert.equal(w.end, now);
  assert.equal(w.prevStart, at("2026-12-06T23:00:00Z"));
  assert.equal(w.prevEnd, w.start);
});

test("statWindow: month and year are the previous full ones", () => {
  const m = statWindow("month", now, TZ);
  assert.equal(m.start, at("2026-10-31T23:00:00Z"));
  assert.equal(m.end, at("2026-11-30T23:00:00Z"));
  assert.equal(m.prevStart, at("2026-09-30T22:00:00Z"));
  const y = statWindow("year", now, TZ);
  assert.equal(y.start, at("2024-12-31T23:00:00Z"));
  assert.equal(y.end, at("2025-12-31T23:00:00Z"));
});

test("statWindow: January's previous month is December", () => {
  const jan = at("2027-01-10T12:00:00Z");
  assert.equal(statWindow("this_month", jan, TZ).prevStart, at("2026-11-30T23:00:00Z"));
  assert.equal(statWindow("month", jan, TZ).start, at("2026-11-30T23:00:00Z"));
});

const history = [
  l("2026-12-14T10:00:00Z", "A"),
  l("2026-12-14T09:00:00Z", "A"),
  l("2026-12-10T09:00:00Z", "B"),
  ...Array.from({ length: 6 }, (_, i) => l(`2026-12-0${i + 1}T09:00:00Z`, "B")),
  ...Array.from({ length: 6 }, (_, i) => l(`2026-11-2${i + 1}T09:00:00Z`, "C")),
].sort((a, b) => b.ts - a.ts);

test("listensBetween keeps [start, end)", () => {
  const out = listensBetween(history, at("2026-12-10T09:00:00Z"), at("2026-12-14T10:00:00Z"));
  assert.equal(out.length, 2);
});

test("hourHistogram counts per hour", () => {
  const hours = hourHistogram(history.slice(0, 2), (ts) => new Date(ts * 1000).getUTCHours());
  assert.equal(hours[10], 1);
  assert.equal(hours[9], 1);
  assert.equal(hours.reduce((a, b) => a + b), 2);
});

test("fadingArtists: played much less than in the previous window", () => {
  const w = statWindow("this_month", now, TZ);
  const out = fadingArtists(history, w);
  assert.deepEqual(out.map((a) => [a.name, a.before, a.after]), [["C", 6, 0]]);
  // B kept 7 plays this month: not fading.
});
