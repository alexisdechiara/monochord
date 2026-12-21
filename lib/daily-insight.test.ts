import { test } from "node:test";
import assert from "node:assert/strict";
import { dailyInsight, insightCandidates } from "./daily-insight.ts";

const artist = { name: "Air", mbid: null };

test("nothing to say gives null", () => {
  assert.equal(dailyInsight({ today: "2026-12-21" }), null);
});

test("streak close to the record, or beating it", () => {
  assert.deepEqual(insightCandidates({ today: "x", streak: { current: 18, longest: 20 } }), [
    { id: "streakRecord", current: 18, longest: 20, left: 2 },
  ]);
  assert.deepEqual(insightCandidates({ today: "x", streak: { current: 21, longest: 21 } }), [
    { id: "streakIsRecord", days: 21 },
  ]);
  assert.deepEqual(insightCandidates({ today: "x", streak: { current: 2, longest: 3 } }), []);
});

test("small or flat weeks are not news", () => {
  assert.deepEqual(insightCandidates({ today: "x", week: { count: 12, previous: 5 } }), []);
  assert.deepEqual(insightCandidates({ today: "x", week: { count: 110, previous: 100 } }), []);
  assert.equal(insightCandidates({ today: "x", week: { count: 50, previous: 100 } })[0]?.id, "weekChange");
});

test("same fact all day, and the pick moves with the date", () => {
  const input = {
    streak: { current: 18, longest: 20 },
    rediscover: { artist, lastTs: 0, count: 40 },
    peakHour: 21,
    topArtist: { artist, count: 30, total: 200 },
  };
  const a = dailyInsight({ ...input, today: "2026-12-21" });
  assert.deepEqual(dailyInsight({ ...input, today: "2026-12-21" }), a);
  const ids = new Set(
    Array.from({ length: 30 }, (_, i) => dailyInsight({ ...input, today: `2026-11-${String(i + 1).padStart(2, "0")}` })?.id),
  );
  assert.ok(ids.size > 1);
});
