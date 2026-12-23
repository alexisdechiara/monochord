// Run with: npm run test:unit   (node --test, native TypeScript)
import test from "node:test";
import assert from "node:assert/strict";
import {
  forgottenLoves,
  groupLovesByArtist,
  groupLovesByYear,
  listensOfLoves,
  mostLovedArtists,
  parseShow,
  withKnownArtists,
} from "./loves-stats.ts";

const rows = [
  { artistName: "Pomme", artistMbid: "p", t: 1 },
  { artistName: "Clou", artistMbid: null, t: 2 },
  { artistName: "Pomme", artistMbid: "p", t: 3 },
  { artistName: "clou", artistMbid: null, t: 4 },
  { artistName: "Ysé", artistMbid: null, t: 5 },
];

test("mostLovedArtists counts, ranks and computes shares", () => {
  const out = mostLovedArtists(rows);
  assert.deepEqual(out.map((a) => [a.name, a.count]), [["Clou", 2], ["Pomme", 2], ["Ysé", 1]]);
  assert.equal(out[2].share, 0.2);
  assert.deepEqual(mostLovedArtists([]), []);
});

test("groupLovesByArtist keeps order inside each artist", () => {
  const groups = groupLovesByArtist(rows);
  assert.deepEqual(groups.map((g) => [g.name, g.rows.map((r) => r.t)]), [["Clou", [2, 4]], ["Pomme", [1, 3]], ["Ysé", [5]]]);
});

test("parseShow clamps to steps", () => {
  assert.equal(parseShow(undefined), 24);
  assert.equal(parseShow("30"), 48);
  assert.equal(parseShow("10000"), 480);
  assert.equal(parseShow("abc"), 24);
});

test("a love without a name finds its listen by MBID, then by MSID", () => {
  const a = { recordingMbid: "m1", msid: "s1", track: "newest" };
  const b = { recordingMbid: "m1", msid: "s2", track: "older" };
  const c = { recordingMbid: null, msid: "s3", track: "unlinked" };
  assert.deepEqual(
    listensOfLoves(
      [{ recording_mbid: "m1" }, { recording_mbid: null, recording_msid: "s3" }, { recording_msid: "gone" }, {}],
      [a, b, c],
    ),
    [a, c, null, null],
  );
});

test("a row without an artist MBID takes the one known for that name", () => {
  const filled = withKnownArtists([
    { artistName: "Pomme", artistMbid: null },
    { artistName: "pomme", artistMbid: "p" },
    { artistName: "Clou", artistMbid: null },
  ]);
  assert.deepEqual(filled.map((r) => r.artistMbid), ["p", "p", null]);
  assert.equal(mostLovedArtists(filled).length, 2);
});

test("loves are grouped by year in the display time zone", () => {
  // 23:30 UTC on 31 December is already the next year in Paris.
  const at = (iso: string) => ({ lovedAt: Date.parse(iso) / 1000 });
  const groups = groupLovesByYear([at("2026-03-01T10:00:00Z"), at("2025-12-31T23:30:00Z"), at("2025-06-01T10:00:00Z")], "Europe/Paris");
  assert.deepEqual(groups.map((g) => [g.year, g.rows.length]), [[2026, 2], [2025, 1]]);
});

test("forgottenLoves keeps the most played loves not heard for six months, longest silence first", () => {
  const now = 2_000_000_000;
  const ago = (months: number) => now - Math.round(months * 30.44 * 86_400) - 60;
  const love = (trackName: string, recordingMbid: string | null = null) => ({
    trackName,
    recordingMbid,
    artistName: "Pomme",
    artistMbid: null,
  });
  const listen = (track: string, months: number, recordingMbid: string | null = null) => ({
    ts: ago(months),
    track,
    artist: "pomme",
    recordingMbid,
  });
  const loves = [love("Seven"), love("Eleven", "m11"), love("Recent"), love("Once"), love("Never"), love("Other release", "m1")];
  const listens = [
    listen("Recent", 1),
    listen("Other release", 2, "m2"),
    listen("Seven", 7),
    listen("Seven", 8),
    listen("Once", 9),
    listen("Eleven (live)", 11, "m11"),
    listen("Eleven (live)", 12, "m11"),
    listen("Other release", 20, "m1"),
  ];
  assert.deepEqual(
    forgottenLoves(loves, listens, now, 2).map((f) => [f.love.trackName, f.months]),
    [["Eleven", 11], ["Seven", 7]],
  );
  assert.equal(forgottenLoves(loves, listens, now, 9).length, 3);
});
