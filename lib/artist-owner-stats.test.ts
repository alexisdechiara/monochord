// Run with: npm run test:unit   (node --test, native TypeScript)
import test from "node:test";
import assert from "node:assert/strict";
import { artistOwnerStats, worldComparison } from "./artist-owner-stats.ts";
import type { StoredListen } from "./listen-history-core.ts";

function l(iso: string, artist: string, mbids: string[] = [], track = "t", rec: string | null = null): StoredListen {
  const ts = Math.floor(Date.parse(iso) / 1000);
  return {
    ts, msid: `m${ts}${artist}${track}`, track, artist, release: null,
    recordingMbid: rec, releaseMbid: null, releaseGroupMbid: null,
    artistMbids: mbids, durationMs: null, caaReleaseMbid: null, caaId: null,
  };
}
const NOW = Math.floor(Date.parse("2026-12-16T12:00:00Z") / 1000);
const YSE = { mbid: "y", name: "Ysé" };

test("no listens of the artist gives null", () => {
  assert.equal(artistOwnerStats([l("2026-12-01T10:00:00Z", "Other")], YSE, NOW, "Europe/Paris"), null);
});

test("counts by MBID, falls back to the name for unmapped listens only", () => {
  const listens = [
    l("2026-12-10T10:00:00Z", "Ysé", ["y"], "A", "ra"),
    l("2026-12-11T10:00:00Z", "ysé ", [], "A", null),
    l("2026-11-02T10:00:00Z", "Ysé", ["other-mbid"], "B"), // same name, other artist
    l("2025-01-02T10:00:00Z", "Ysé", ["y"], "A", "ra"),
    l("2026-12-12T10:00:00Z", "Big", ["b"]),
    l("2026-12-12T11:00:00Z", "Big", ["b"]),
    l("2026-12-12T12:00:00Z", "Big", ["b"]),
    l("2026-12-12T13:00:00Z", "Big", ["b"]),
  ];
  const s = artistOwnerStats(listens, YSE, NOW, "Europe/Paris")!;
  assert.equal(s.count, 3);
  assert.equal(s.rank, 2);
  assert.equal(s.share, 3 / 8);
  assert.equal(s.months.length, 12);
  assert.deepEqual(s.months[11], { year: 2026, month: 12, count: 2 });
  assert.equal(s.months[0].month, 1);
  assert.equal(s.firstTs, Math.floor(Date.parse("2025-01-02T10:00:00Z") / 1000));
  assert.deepEqual(s.tracks[0], { name: "A", mbid: "ra", count: 2 });
});

test("guest appearances count as listens but don't lift the rank above the tops", () => {
  const listens = [
    l("2026-12-10T10:00:00Z", "Ysé", ["y"]),
    l("2026-12-10T11:00:00Z", "Big, Ysé", ["b", "y"]),
    l("2026-12-10T12:00:00Z", "Big, Ysé", ["b", "y"]),
  ];
  const s = artistOwnerStats(listens, YSE, NOW, "Europe/Paris")!;
  assert.equal(s.count, 3);
  assert.equal(s.rank, 2); // Big leads as primary artist, 2 to 1
});

test("world comparison: rank among top listeners and share of world listens", () => {
  const world = { total_listen_count: 1000, listeners: [{ user_name: "x", listen_count: 90 }, { user_name: "Me", listen_count: 50 }] };
  assert.deepEqual(worldComparison("me", 50, world), { listenerRank: 2, worldShare: 0.05 });
  assert.deepEqual(worldComparison("me", 50, null), { listenerRank: null, worldShare: null });
  assert.deepEqual(worldComparison("zz", 5, { listeners: [] }), { listenerRank: null, worldShare: null });
});
