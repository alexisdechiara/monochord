// Run with: npm run test:unit   (node --test, native TypeScript)
import test from "node:test";
import assert from "node:assert/strict";
import { parseStored, recentReleases, releaseDateMs, type ReleaseGroupLike } from "./recent-releases-core.ts";

const NOW = Date.UTC(2026, 11, 17, 15);
const rg = (id: string, date: string | null, type = "Album", secondary: string[] = []): ReleaseGroupLike => ({
  id,
  title: `T${id}`,
  "primary-type": type,
  "secondary-types": secondary,
  "first-release-date": date,
});

test("release dates need at least a month", () => {
  assert.equal(releaseDateMs("2026-12"), Date.UTC(2026, 11, 1));
  assert.equal(releaseDateMs("2026-12-05"), Date.UTC(2026, 11, 5));
  assert.equal(releaseDateMs("2026"), null);
  assert.equal(releaseDateMs(null), null);
});

test("keeps recent albums, EPs, singles and mixtapes; drops old, vague, live, compilations", () => {
  const out = recentReleases(
    [
      {
        mbid: "a",
        name: "A",
        groups: [
          rg("1", "2026-12-01"),
          rg("2", "2026-10-01", "EP"),
          rg("3", "2026-11-20", "Single"),
          rg("4", "2026-11-01", "Album", ["Mixtape/Street"]),
          rg("5", "2026-11-01", "Album", ["Live"]),
          rg("6", "2026-11-01", "Album", ["Compilation"]),
          rg("7", "2025-01-01"),
          rg("8", "2026"),
          rg("9", "2026-11-01", "Broadcast"),
        ],
      },
    ],
    NOW,
  );
  assert.deepEqual(out.map((r) => r.mbid), ["1", "3", "4", "2"]);
  assert.ok(out.every((r) => !r.upcoming));
});

test("upcoming releases come first, soonest first; shared releases credited once", () => {
  const out = recentReleases(
    [
      { mbid: "a", name: "A", groups: [rg("x", "2026-12-10"), rg("u2", "2027-03-01")] },
      { mbid: "b", name: "B", groups: [rg("x", "2026-12-10"), rg("u1", "2027-01-15")] },
    ],
    NOW,
  );
  assert.deepEqual(out.map((r) => [r.mbid, r.artist, r.upcoming]), [
    ["u1", "B", true],
    ["u2", "A", true],
    ["x", "A", false],
  ]);
});

test("limit, with upcoming capped at a third", () => {
  const groups = [
    ...Array.from({ length: 10 }, (_, i) => rg(`u${i}`, `2027-0${(i % 5) + 1}-01`)),
    ...Array.from({ length: 10 }, (_, i) => rg(`p${i}`, `2026-11-${String(i + 1).padStart(2, "0")}`)),
  ];
  const out = recentReleases([{ mbid: "a", name: "A", groups }], NOW, 6);
  assert.equal(out.length, 6);
  assert.equal(out.filter((r) => r.upcoming).length, 2);
});

test("parseStored rejects junk", () => {
  assert.equal(parseStored("nope"), null);
  assert.equal(parseStored(JSON.stringify({ version: 2 })), null);
  assert.equal(parseStored(JSON.stringify({ version: 1, computedAt: 1, artistsChecked: 0, releases: [] }))?.version, 1);
});

import { followRuleSchema, pickFollowed } from "./recent-releases-core.ts";

test("pickFollowed: top N keeps the warm-up order, min uses all-time counts, capped", () => {
  const recent = [{ mbid: "r1", name: "R1" }, { mbid: "r2", name: "R2" }, { mbid: "r3", name: "R3" }];
  assert.deepEqual(pickFollowed({ mode: "top", count: 2 }, recent, []).map((a) => a.mbid), ["r1", "r2"]);
  const allTime = [
    { artist_mbid: "a", artist_name: "A", listen_count: 90 },
    { artist_mbid: null, artist_name: "NoId", listen_count: 50 },
    { artist_mbid: "b", artist_name: "B", listen_count: 25 },
    { artist_mbid: "c", artist_name: "C", listen_count: 24 },
  ];
  assert.deepEqual(pickFollowed({ mode: "min", listens: 25 }, recent, allTime).map((a) => a.mbid), ["a", "b"]);
  const many = Array.from({ length: 300 }, (_, i) => ({ artist_mbid: `m${i}`, artist_name: `M${i}`, listen_count: 1000 - i }));
  assert.equal(pickFollowed({ mode: "min", listens: 1 }, [], many).length, 100);
});

test("followRuleSchema bounds", () => {
  assert.ok(followRuleSchema.safeParse({ mode: "top", count: 50 }).success);
  assert.ok(!followRuleSchema.safeParse({ mode: "top", count: 500 }).success);
  assert.ok(!followRuleSchema.safeParse({ mode: "min", listens: 0 }).success);
});
