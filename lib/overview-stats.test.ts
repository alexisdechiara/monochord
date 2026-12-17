// Run with: npm run test:unit   (node --test, native TypeScript)
import test from "node:test";
import assert from "node:assert/strict";
import { calendarLevel, makeLocalizer, overviewStats, peakHour } from "./overview-stats.ts";
import type { StoredListen } from "./listen-history-core.ts";

function l(iso: string, artist: string): StoredListen {
  const ts = Math.floor(Date.parse(iso) / 1000);
  return {
    ts,
    msid: `m${ts}${artist}`,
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

const NOW = Math.floor(Date.parse("2026-12-14T12:00:00Z") / 1000);

test("localizer uses the given time zone", () => {
  const paris = makeLocalizer("Europe/Paris");
  // 23:30 UTC on 31 Dec is already 1 Jan in Paris.
  assert.deepEqual(paris(Date.parse("2025-12-31T23:30:00Z") / 1000), { y: 2026, m: 1, d: 1, h: 0 });
  const utc = makeLocalizer("UTC");
  assert.deepEqual(utc(Date.parse("2025-12-31T23:30:00Z") / 1000), { y: 2025, m: 12, d: 31, h: 23 });
});

test("12-month window includes the current month and drops older listens", () => {
  const listens = [
    l("2026-12-14T10:00:00Z", "A"),
    l("2026-12-13T10:00:00Z", "A"),
    l("2026-11-02T10:00:00Z", "B"),
    l("2026-11-01T10:00:00Z", "B"),
    l("2026-11-01T09:00:00Z", "B"),
    l("2026-01-05T10:00:00Z", "C"),
    l("2025-12-31T10:00:00Z", "D"), // outside: window starts January 2026
  ];
  const s = overviewStats(listens, NOW, "UTC");
  assert.equal(s.listenCount, 6);
  assert.equal(s.months.length, 12);
  assert.deepEqual(s.months[0], { year: 2026, month: 1, count: 1, current: false });
  assert.deepEqual(s.months[11], { year: 2026, month: 12, count: 2, current: true });
  assert.equal(s.distinctArtists, 3);
  assert.equal(s.distinctArtistsThisMonth, 1);
  assert.equal(s.top10Share, 1);
  assert.equal(s.otherArtists, 0);
  assert.equal(s.recordMonth?.month, 11);
  assert.equal(s.recordMonth?.count, 3);
  assert.equal(s.recordMonth?.changeVsPrevious, null); // October had none
  assert.equal(s.hours[10], 5);
  assert.equal(s.topArtists[0].artist_name, "B");
  // The December 2025 listen is still in the rolling-year calendar.
  assert.equal(s.calendar.days.find((d) => d.date === "2025-12-31")?.count, 1);
});

test("calendar starts on a Monday, ends today and finds streaks", () => {
  const listens = [
    l("2026-12-14T10:00:00Z", "A"),
    l("2026-12-13T10:00:00Z", "A"),
    l("2026-12-13T11:00:00Z", "A"),
    l("2026-12-12T10:00:00Z", "A"),
    l("2026-12-10T10:00:00Z", "A"),
  ];
  const { calendar } = overviewStats(listens, NOW, "UTC");
  assert.equal(calendar.days[0].weekday, 0);
  assert.equal(new Date(calendar.days[0].date + "T00:00:00Z").getUTCDay(), 1);
  assert.equal(calendar.days.at(-1)?.date, "2026-12-14");
  assert.ok(calendar.days.length >= 365 && calendar.days.length <= 371);
  assert.equal(calendar.activeDays, 4);
  assert.equal(calendar.longestStreak, 3);
  assert.deepEqual(calendar.biggestDay, { date: "2026-12-13", count: 2 });
});

test("record month change compares with the month before", () => {
  const listens = [
    l("2026-11-03T10:00:00Z", "A"),
    l("2026-11-02T10:00:00Z", "A"),
    l("2026-11-01T10:00:00Z", "A"),
    l("2026-10-01T10:00:00Z", "A"),
    l("2026-10-02T10:00:00Z", "A"),
  ];
  const s = overviewStats(listens, NOW, "UTC");
  assert.equal(s.recordMonth?.changeVsPrevious, 0.5);
});

test("empty history gives zeros, not NaN", () => {
  const s = overviewStats([], NOW, "UTC");
  assert.equal(s.listenCount, 0);
  assert.equal(s.top10Share, 0);
  assert.equal(s.recordMonth, null);
  assert.equal(s.calendar.biggestDay, null);
  assert.equal(peakHour(s.hours), null);
});

test("peak hour and calendar levels", () => {
  const hours = new Array(24).fill(0);
  hours[20] = 5;
  hours[8] = 3;
  assert.equal(peakHour(hours), 20);
  assert.equal(calendarLevel(0, 10), 0);
  assert.equal(calendarLevel(2, 10), 1);
  assert.equal(calendarLevel(5, 10), 2);
  assert.equal(calendarLevel(7, 10), 3);
  assert.equal(calendarLevel(10, 10), 4);
});

test("calendar legend ranges match the levels", async () => {
  const { calendarLevelRanges } = await import("./overview-stats.ts");
  const ranges = calendarLevelRanges(20);
  assert.deepEqual(ranges, [
    { level: 1, from: 1, to: 5 },
    { level: 2, from: 6, to: 10 },
    { level: 3, from: 11, to: 15 },
    { level: 4, from: 16, to: 20 },
  ]);
  for (const r of ranges) {
    assert.equal(calendarLevel(r.from, 20), r.level);
    assert.equal(calendarLevel(r.to, 20), r.level);
  }
  assert.deepEqual(calendarLevelRanges(2), [
    { level: 2, from: 1, to: 1 },
    { level: 4, from: 2, to: 2 },
  ]);
});

test("this week is compared with the same stretch of the week before", () => {
  // NOW is Monday 14 Dec 2026, 13:00 in Paris.
  const listens = [
    l("2026-12-14T08:00:00Z", "A"),
    l("2026-12-07T15:00:00Z", "A"), // later in the day than now: not counted
    l("2026-12-07T10:00:00Z", "A"),
    l("2026-12-06T10:00:00Z", "A"), // the Sunday before: outside both
  ];
  assert.deepEqual(overviewStats(listens, NOW, "Europe/Paris").week, { count: 1, previous: 1 });
});
