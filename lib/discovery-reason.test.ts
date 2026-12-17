import test from "node:test";
import assert from "node:assert/strict";

import type { StoredListen } from "./listen-history-core.ts";
import { discoveryReason } from "./discovery-reason.ts";

const DAY = 86_400;
const NOW = 1_800_000_000;

function listen(ts: number, mbid: string): StoredListen {
  return {
    ts, msid: null, track: "t", artist: mbid, release: null, recordingMbid: null, releaseMbid: null,
    releaseGroupMbid: null, artistMbids: [mbid], durationMs: null, caaReleaseMbid: null, caaId: null,
  };
}

const related = [
  { mbid: "old-a", name: "Old A" },
  { mbid: "old-b", name: "Old B" },
  { mbid: "later", name: "Later" },
];

test("a recent discovery lists the related artists known before it", () => {
  const listens = [
    listen(NOW - 1 * DAY, "new"),
    listen(NOW - 2 * DAY, "later"),
    listen(NOW - 3 * DAY, "new"),
    listen(NOW - 10 * DAY, "new"),
    listen(NOW - 100 * DAY, "old-b"),
    listen(NOW - 200 * DAY, "old-a"),
    listen(NOW - 210 * DAY, "old-a"),
  ];
  const r = discoveryReason(listens, "new", NOW, related);
  assert.equal(r?.count, 3);
  assert.equal(r?.firstTs, NOW - 10 * DAY);
  assert.deepEqual(r?.related.map((a) => a.name), ["Old A", "Old B"]);
});

test("an old favourite or a passing listen is not a discovery", () => {
  const old = [listen(NOW - DAY, "x"), listen(NOW - 2 * DAY, "x"), listen(NOW - 90 * DAY, "x")];
  assert.equal(discoveryReason(old, "x", NOW, related), null);
  const once = [listen(NOW - DAY, "y"), listen(NOW - 2 * DAY, "y")];
  assert.equal(discoveryReason(once, "y", NOW, related), null);
});
