// Run with: npm run test:unit   (node --test, native TypeScript)
import test from "node:test";
import assert from "node:assert/strict";
import { artistsToWarm } from "./cache-warmup-core.ts";
import type { StoredListen } from "./listen-history-core.ts";

const DAY = 86_400;
const NOW = 1000 * DAY;

function l(daysAgo: number, artist: string, mbid: string | null): StoredListen {
  const ts = NOW - daysAgo * DAY;
  return {
    ts,
    msid: `m${ts}-${artist}`,
    track: "t",
    artist,
    release: null,
    recordingMbid: null,
    releaseMbid: null,
    releaseGroupMbid: null,
    artistMbids: mbid ? [mbid] : [],
    durationMs: null,
    caaReleaseMbid: null,
    caaId: null,
  };
}

test("this month's leader comes first, then each period's head, each artist once", () => {
  // Newest first.
  const listens = [
    l(1, "New", "n"),
    l(2, "New", "n"),
    l(3, "Old", "o"),
    l(100, "Year", "y"),
    l(101, "Year", "y"),
    l(102, "Year", "y"),
    l(900, "Old", "o"),
    l(901, "Old", "o"),
    l(902, "Old", "o"),
    l(903, "Old", "o"),
  ];
  assert.deepEqual(
    artistsToWarm(listens, NOW).map((a) => a.name),
    ["New", "Year", "Old"],
  );
});

test("artists without an MBID are skipped and the limit holds", () => {
  const listens = [l(1, "NoId", null), l(2, "A", "a"), l(3, "B", "b"), l(4, "C", "c")];
  assert.deepEqual(artistsToWarm(listens, NOW, 2).map((a) => a.mbid), ["a", "b"]);
});
