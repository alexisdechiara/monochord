// Run with: npm run test:unit   (node --test, native TypeScript)
import test from "node:test";
import assert from "node:assert/strict";
import { groupLovesByArtist, mostLovedArtists, parseShow } from "./loves-stats.ts";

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
