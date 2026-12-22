import { test } from "node:test";
import assert from "node:assert/strict";
import type { GraphNode } from "./artist-graph-types.ts";
import type { StoredListen } from "./listen-history-core.ts";
import { makeLocalizer } from "./overview-stats.ts";
import { monthAt, relationsTimeline, replayMonth, replayStep } from "./relations-replay.ts";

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

test("listens are counted per artist and month, in the display time zone", () => {
  const timeline = relationsTimeline({ nodes, builtAt: 7 }, history, paris);
  assert.deepEqual(timeline, { builtAt: 7, start: [2023, 11], months: 4, counts: [[0, 2, 2, 1, 3, 1], [3, 2], []] });
  assert.deepEqual([0, 1, 2, 3].map((m) => Object.values(monthAt(timeline!, m)).join("-")), ["2023-11", "2023-12", "2024-1", "2024-2"]);
});

test("nothing listened to, nothing to replay", () => {
  assert.equal(relationsTimeline({ nodes, builtAt: 7 }, [], paris), null);
});

test("a month shows what was heard so far, who is new and who led", () => {
  const timeline = relationsTimeline({ nodes, builtAt: 7 }, history, paris)!;
  assert.deepEqual(replayMonth(timeline, 0), { counts: [2, 0, 0], fresh: [0], top: 0, listens: 2 });
  assert.deepEqual(replayMonth(timeline, 1), { counts: [2, 0, 0], fresh: [], top: null, listens: 0 });
  assert.deepEqual(replayMonth(timeline, 3), { counts: [4, 2, 0], fresh: [1], top: 1, listens: 3 });
});

test("a long history plays faster, within bounds", () => {
  assert.equal(replayStep(6), 800);
  assert.equal(replayStep(80), 500);
  assert.equal(replayStep(400), 220);
});
