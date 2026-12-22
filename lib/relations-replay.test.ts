import { test } from "node:test";
import assert from "node:assert/strict";
import type { GraphNode } from "./artist-graph-types.ts";
import type { StoredListen } from "./listen-history-core.ts";
import { makeLocalizer } from "./overview-stats.ts";
import { dateAt, relationsTimeline, replayCursor, replayMonth, replayPace } from "./relations-replay.ts";

const nodes = ["a", "b", "c"].map((id) => ({ id, name: id }) as GraphNode);
const listen = (iso: string, ...artistMbids: string[]) => ({ ts: Date.parse(iso) / 1000, artistMbids }) as StoredListen;
const paris = makeLocalizer("Europe/Paris");

// Newest first, like the stored history.
const history = [
  listen("2024-02-10T12:00:00Z", "a", "b"),
  listen("2024-02-01T12:00:00Z", "b"),
  listen("2023-12-31T23:30:00Z", "a"), // already January in Paris
  listen("2023-11-05T12:00:00Z", "a", "a"),
  listen("2023-11-04T12:00:00Z", "a"),
  listen("2023-01-04T12:00:00Z", "off the map"),
];

const day = (timeline: { start: [number, number, number] }, at: number) => dateAt(timeline, at).toISOString().slice(0, 10);

test("listens are counted per artist and day, in the display time zone", () => {
  const timeline = relationsTimeline({ nodes, builtAt: 7 }, history, paris)!;
  assert.deepEqual(timeline, {
    builtAt: 7,
    start: [2023, 11, 4],
    days: 99,
    counts: [[0, 1, 1, 1, 58, 1, 98, 1], [89, 1, 98, 1], []],
  });
  assert.deepEqual([0, 58, 89, 98].map((at) => day(timeline, at)), ["2023-11-04", "2024-01-01", "2024-02-01", "2024-02-10"]);
});

test("nothing listened to, nothing to replay", () => {
  assert.equal(relationsTimeline({ nodes, builtAt: 7 }, [], paris), null);
});

test("the cursor adds up the days, forward and back", () => {
  const cursor = replayCursor(relationsTimeline({ nodes, builtAt: 7 }, history, paris)!);
  assert.deepEqual(cursor.moveTo(0), { born: [0], changed: [0] });
  assert.deepEqual(cursor.moveTo(1), { born: [], changed: [0] });
  assert.deepEqual(cursor.moveTo(40), { born: [], changed: [] });
  assert.deepEqual(cursor.moveTo(98), { born: [1], changed: [0, 1] });
  assert.deepEqual(cursor.counts, [4, 2, 0]);
  assert.deepEqual(cursor.moveTo(60), { born: [], changed: [0, 1] });
  assert.deepEqual(cursor.counts, [3, 0, 0]);
  assert.equal(cursor.day, 60);
  cursor.moveTo(98);
  assert.deepEqual(cursor.counts, [4, 2, 0]);
});

test("a day tells its month so far", () => {
  const timeline = relationsTimeline({ nodes, builtAt: 7 }, history, paris)!;
  assert.deepEqual(replayMonth(timeline, 1), { heard: 1, fresh: 1, top: 0, listens: 2 });
  assert.deepEqual(replayMonth(timeline, 40), { heard: 1, fresh: 0, top: null, listens: 0 });
  assert.deepEqual(replayMonth(timeline, 90), { heard: 2, fresh: 1, top: 1, listens: 1 });
  assert.deepEqual(replayMonth(timeline, 98), { heard: 2, fresh: 1, top: 1, listens: 3 });
});

test("a long history plays faster", () => {
  assert.equal(replayPace(200), 8);
  assert.equal(replayPace(7500), 100);
});
