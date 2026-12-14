// Run with: npm run test:unit   (node --test, native TypeScript)
import test from "node:test";
import assert from "node:assert/strict";
import { topsSince } from "./listen-aggregate.ts";
import type { StoredListen } from "./listen-history-core.ts";

function l(ts: number, artist: string, track: string, extra: Partial<StoredListen> = {}): StoredListen {
  return {
    ts,
    msid: `m${ts}`,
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
    ...extra,
  };
}

test("topsSince counts only the window and ranks by plays", () => {
  const listens = [
    l(100, "A", "x", { release: "Album", releaseGroupMbid: "rg1" }),
    l(90, "B", "y"),
    l(80, "a", "X", { release: "Album", releaseGroupMbid: "rg1" }),
    l(70, "B", "z"),
    l(60, "B", "y"),
    l(10, "C", "old"),
  ];
  const t = topsSince(listens, 50);
  assert.equal(t.listenCount, 5);
  assert.deepEqual(t.artists.map((a) => [a.artist_name, a.listen_count]), [["B", 3], ["A", 2]]);
  assert.deepEqual(t.tracks.map((x) => [x.track_name, x.listen_count]), [["x", 2], ["y", 2], ["z", 1]]);
  assert.deepEqual(t.albums.map((a) => [a.release_group_mbid, a.listen_count]), [["rg1", 2]]);
});

test("topsSince groups by MBID when present and respects the limit", () => {
  const listens = [
    l(5, "Artist feat. X", "t1", { artistMbids: ["a1"] }),
    l(4, "Artist", "t2", { artistMbids: ["a1"] }),
    l(3, "Other", "t3"),
  ];
  const t = topsSince(listens, 0, 1);
  assert.equal(t.artists.length, 1);
  assert.equal(t.artists[0].artist_mbid, "a1");
  assert.equal(t.artists[0].listen_count, 2);
});

test("topsSince on an empty window", () => {
  assert.deepEqual(topsSince([l(1, "A", "x")], 10), {
    listenCount: 0,
    artists: [],
    albums: [],
    tracks: [],
  });
});
