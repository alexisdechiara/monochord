// Run with: npm run test:unit   (node --test, native TypeScript)
import test from "node:test";
import assert from "node:assert/strict";
import { artistAnniversaries, monthDiscoveries, onThisDay, rediscoveries } from "./listening-memories.ts";
import { makeLocalizer } from "./overview-stats.ts";
import type { StoredListen } from "./listen-history-core.ts";

function l(iso: string, artist: string, track = "t"): StoredListen {
  const ts = Math.floor(Date.parse(iso) / 1000);
  return {
    ts,
    msid: `m${ts}${artist}${track}`,
    track,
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

const newestFirst = (ls: StoredListen[]) => ls.sort((a, b) => b.ts - a.ts);
const repeat = (n: number, iso: string, artist: string) =>
  Array.from({ length: n }, (_, i) => l(new Date(Date.parse(iso) + i * 60_000).toISOString(), artist));

const NOW = Math.floor(Date.parse("2026-12-17T12:00:00Z") / 1000);
const paris = makeLocalizer("Europe/Paris");

test("on this day groups earlier years, newest first, in the local time zone", () => {
  const listens = newestFirst([
    l("2026-12-17T08:00:00Z", "Today"), // this year: left out
    l("2025-12-17T10:00:00Z", "A", "x"),
    l("2025-12-17T11:00:00Z", "A", "x"),
    l("2025-12-17T12:00:00Z", "B", "y"),
    l("2025-12-16T23:30:00Z", "Late"), // 00:30 on the 17th in Paris
    l("2025-12-18T10:00:00Z", "Other day"),
    l("2023-12-17T10:00:00Z", "C"),
  ]);
  const days = onThisDay(listens, NOW, paris);
  assert.deepEqual(days.map((d) => [d.year, d.yearsAgo, d.count]), [
    [2025, 1, 4],
    [2023, 3, 1],
  ]);
  assert.equal(days[0].artists[0].artist_name, "A");
  assert.equal(days[0].tracks[0].track_name, "x");
});

test("anniversaries need enough listens, a full year and a date within the window", () => {
  const listens = newestFirst([
    ...repeat(25, "2024-12-17T10:00:00Z", "Today"), // 2 years today
    ...repeat(25, "2025-12-20T10:00:00Z", "Soon"), // 1 year in 3 days
    ...repeat(30, "2023-12-20T10:00:00Z", "Soon too"), // 3 years in 3 days
    ...repeat(25, "2025-12-30T10:00:00Z", "Later"), // outside 7 days
    ...repeat(5, "2025-12-18T10:00:00Z", "Few"), // too few listens
    ...repeat(25, "2026-12-18T09:00:00Z", "New"), // less than a year (future-dated test)
  ]);
  const rows = artistAnniversaries(listens, NOW, paris);
  assert.deepEqual(rows.map((r) => [r.artist_name, r.years, r.inDays]), [
    ["Today", 2, 0],
    ["Soon too", 3, 3],
    ["Soon", 1, 3],
  ]);
});

test("anniversaries wrap around New Year", () => {
  const now = Math.floor(Date.parse("2026-12-29T12:00:00Z") / 1000);
  const listens = newestFirst(repeat(25, "2025-01-02T10:00:00Z", "Jan"));
  const rows = artistAnniversaries(listens, now, paris);
  assert.deepEqual(rows.map((r) => [r.years, r.inDays]), [[2, 4]]);
});

test("rediscoveries are well-played artists left aside, most played first", () => {
  const listens = newestFirst([
    ...repeat(40, "2025-01-10T10:00:00Z", "Old favourite"),
    ...repeat(35, "2025-03-10T10:00:00Z", "Other favourite"),
    ...repeat(50, "2025-01-10T10:00:00Z", "Still played"),
    l("2026-12-01T10:00:00Z", "Still played"),
    ...repeat(10, "2024-01-10T10:00:00Z", "Barely"),
  ]);
  const rows = rediscoveries(listens, NOW);
  assert.deepEqual(rows.map((r) => [r.artist_name, r.listen_count]), [
    ["Old favourite", 40],
    ["Other favourite", 35],
  ]);
});

test("month discoveries: the most played artist first heard that month, local time", () => {
  const rows = [
    ...Array.from({ length: 12 }, () => l("2026-03-31T23:30:00Z", "Air")), // 1 April in Paris
    ...Array.from({ length: 15 }, () => l("2026-04-10T12:00:00Z", "Pomme")),
    ...Array.from({ length: 3 }, () => l("2026-04-11T12:00:00Z", "Rare")),
    ...Array.from({ length: 20 }, () => l("2025-01-10T12:00:00Z", "Old")),
  ];
  assert.deepEqual(monthDiscoveries(rows, ["2026-03", "2026-04"], paris), {
    "2026-04": { name: "Pomme", mbid: null, count: 15 },
  });
});
