// Run with: npm run test:unit   (node --test, native TypeScript)
import test from "node:test";
import assert from "node:assert/strict";
import { activityMetrics } from "./stats-metrics.ts";
import { ESTIMATED_TRACK_MS } from "./listening-records.ts";
import type { StoredListen } from "./listen-history-core.ts";

const l = (ts: number, artist: string, durationMs: number | null = 3_600_000): StoredListen => ({
  ts,
  msid: `m${ts}`,
  track: "t",
  artist,
  release: null,
  recordingMbid: null,
  releaseMbid: null,
  releaseGroupMbid: null,
  artistMbids: [],
  durationMs,
  caaReleaseMbid: null,
  caaId: null,
});

test("activity metrics per bucket and in total", () => {
  const buckets = [
    { start: 0, end: 100 },
    { start: 100, end: 200 },
  ];
  const m = activityMetrics(
    [l(10, "A"), l(20, "A"), l(150, "A"), l(160, "B", null), l(250, "C")],
    buckets,
  );
  assert.deepEqual(m.listens, { values: [2, 2], total: 4 });
  // A in both buckets counts once over the period.
  assert.deepEqual(m.artists, { values: [1, 2], total: 2 });
  const second = 1 + ESTIMATED_TRACK_MS / 3_600_000;
  assert.deepEqual(m.hours.values, [2, Math.round(second * 10) / 10]);
  assert.equal(m.hours.total, Math.round((2 + second) * 10) / 10);
});

test("no buckets, no listens", () => {
  const m = activityMetrics([], []);
  assert.deepEqual(m.listens, { values: [], total: 0 });
});
