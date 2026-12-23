// Run with: npm run test:unit   (node --test, native TypeScript)
import test from "node:test";
import assert from "node:assert/strict";
import { dayBlocks, foldSession, journalDays, journalMonths, pageDays, sessionCovers, sessionItems, spanParts } from "./listen-journal.ts";
import { makeLocalizer } from "./overview-stats.ts";
import type { StoredListen } from "./listen-history-core.ts";

const tz = makeLocalizer("Europe/Paris");

function l(iso: string, track: string, extra: Partial<StoredListen> = {}): StoredListen {
  const ts = Math.floor(Date.parse(iso) / 1000);
  return {
    ts,
    msid: `m${ts}`,
    track,
    artist: "Ysé",
    release: null,
    recordingMbid: null,
    releaseMbid: null,
    releaseGroupMbid: null,
    artistMbids: [],
    durationMs: null,
    caaReleaseMbid: null,
    caaId: null,
    ...extra,
  };
}

// Newest first, like the cache.
const history = [
  l("2026-12-14T15:40:00Z", "Lune", { durationMs: 240_000 }),
  l("2026-12-14T15:10:00Z", "Vent"),
  l("2026-12-14T08:00:00Z", "Matin"),
  // 00:10 in Paris on the 14th, in a session begun at 23:50 on the 13th.
  l("2026-12-13T23:10:00Z", "Halo"),
  l("2026-12-13T22:50:00Z", "Nuit"),
  l("2026-11-30T10:00:00Z", "Ancien"),
];

test("journalDays cuts past 30 minutes and keeps a session on the day it began", () => {
  const days = journalDays(history, tz);
  assert.deepEqual(days.map((d) => [d.key, d.sessions.map((s) => s.listens.length), d.listenCount]), [
    ["2026-12-14", [2, 1], 3],
    ["2026-12-13", [2], 2],
    ["2026-11-30", [1], 1],
  ]);
  const [afternoon] = days[0].sessions;
  assert.equal(afternoon.startHour, 16);
  // 30 minutes apart plus the last track's 4 minutes.
  assert.equal(afternoon.end - afternoon.start, 34 * 60);
  // The morning's only track has no duration: 3 minutes assumed.
  assert.equal(days[0].seconds, 37 * 60);
  assert.deepEqual(journalDays([], tz), []);
});

test("pageDays never cuts a day", () => {
  const days = journalDays(history, tz);
  assert.deepEqual(pageDays(days, 2).map((p) => p.map((d) => d.key)), [
    ["2026-12-14"],
    ["2026-12-13"],
    ["2026-11-30"],
  ]);
  assert.deepEqual(pageDays(days, 4).map((p) => p.length), [2, 1]);
});

const album = (n: number, extra: Partial<StoredListen> = {}) =>
  Array.from({ length: n }, (_, i) =>
    l(new Date(Date.parse("2026-12-14T10:00:00Z") - i * 180_000).toISOString(), `Titre ${i}`, {
      release: "Nuits",
      ...extra,
    }),
  );

test("sessionItems folds four different tracks in a row of one album", () => {
  const items = sessionItems([history[0], ...album(4), history[1]]);
  assert.deepEqual(items.map((i) => [i.kind, i.listens.length]), [["track", 1], ["album", 4], ["track", 1]]);
  const run = items[1];
  assert.ok(run.kind === "album");
  assert.equal(run.release, "Nuits");
  assert.equal(run.seconds, 12 * 60);
  assert.equal(sessionItems(album(3)).length, 3);
  // One track on repeat isn't an album.
  assert.equal(sessionItems(album(6).map((x) => ({ ...x, track: "Boucle" }))).length, 6);
  // No album name: nothing to fold.
  assert.equal(sessionItems(album(6, { release: null })).length, 6);
  // Two albums with the same title stay apart.
  assert.equal(sessionItems([...album(3, { releaseGroupMbid: "a" }), ...album(3, { releaseGroupMbid: "b" })]).length, 6);
});

test("sessionItems names no artist for a compilation", () => {
  const [run] = sessionItems(album(4, { releaseGroupMbid: "a" }).map((x, i) => ({ ...x, artist: `A${i}` })));
  assert.ok(run.kind === "album");
  assert.equal(run.artist, null);
});

test("foldSession only hides three tracks or more", () => {
  const items = sessionItems(album(6, { release: null }));
  assert.deepEqual([foldSession(items).shown.length, foldSession(items).rest.length], [3, 3]);
  assert.equal(foldSession(items.slice(0, 5)).rest.length, 0);
  // An album run past the third line doesn't count as hidden.
  const run = sessionItems(album(4));
  assert.equal(foldSession([...items.slice(0, 3), ...run]).rest.length, 0);
  assert.equal(foldSession([...items.slice(0, 3), ...run, ...items.slice(0, 3)]).hiddenTracks, 3);
});

test("sessionCovers shows each album once", () => {
  assert.equal(sessionCovers([...album(4), history[0], history[1]]).length, 3);
  assert.equal(sessionCovers([...album(4), history[0], history[1]], 2).length, 2);
});

test("journalMonths counts in the display time zone, newest first", () => {
  assert.deepEqual(journalMonths(history, tz), [
    { y: 2026, count: 6, months: [{ y: 2026, m: 12, count: 5 }, { y: 2026, m: 11, count: 1 }] },
  ]);
});

test("spanParts rounds to the minute and never says zero", () => {
  assert.deepEqual([10, 48 * 60, 3599, 3600 + 300].map(spanParts), [
    { h: 0, min: 1 },
    { h: 0, min: 48 },
    { h: 1, min: 0 },
    { h: 1, min: 5 },
  ]);
});

test("dayBlocks gathers stray listens between real sessions", () => {
  const session = (n: number) => ({ start: n, end: n, startHour: 9, listens: album(n) });
  const blocks = dayBlocks([1, 2, 3, 1, 4].map(session));
  assert.deepEqual(blocks.map((b) => [b.kind, b.kind === "loose" ? b.listens.length : b.session.start]), [
    ["loose", 3],
    ["session", 3],
    ["loose", 1],
    ["session", 4],
  ]);
});
