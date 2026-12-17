// Run with: npm run test:unit   (node --test, native TypeScript)
import test from "node:test";
import assert from "node:assert/strict";
import {
  fold,
  galaxyColor,
  initialPositions,
  linkArrays,
  linksOf,
  neighbours,
  periodCounts,
  pointSizes,
  searchNodes,
  SPACE,
  UNLINKED_COLOR,
} from "./relations-view.ts";
import type { ArtistGraph } from "./artist-graph-core.ts";

const node = (id: string, name: string, listens: number, c: number) => ({ id, name, listens, genres: [], themes: [], c });
const graph: ArtistGraph = {
  v: 1,
  builtAt: 0,
  nodes: [node("a", "Angèle", 50, 0), node("b", "Stromae", 30, 0), node("c", "Big Thief", 10, 1), node("d", "Lone", 2, 2)],
  // genre a-b, collab a-b, similar b-c
  edges: [
    [0, 1, 0, 0.8],
    [0, 1, 1, 1],
    [1, 2, 3, 0.4],
  ],
  communities: [
    { label: "pop", size: 2, listens: 80 },
    { label: "folk", size: 1, listens: 10 },
    { label: "", size: 1, listens: 2 },
  ],
  themes: [],
};
const all = new Set(["genre", "collab", "member", "similar"] as const);

test("initial positions are deterministic and inside the space", () => {
  const p = initialPositions(graph);
  assert.deepEqual(p, initialPositions(graph));
  assert.equal(p.length, 8);
  for (const x of p) assert.ok(x > 0 && x < SPACE);
});

test("the unlinked group is grey, galaxies get palette colours", () => {
  assert.equal(galaxyColor(graph, 2), UNLINKED_COLOR);
  assert.notEqual(galaxyColor(graph, 0), galaxyColor(graph, 1));
});

test("period counts fall back to all-time listens", () => {
  assert.deepEqual(periodCounts(graph, null, "30d"), [50, 30, 10, 2]);
  assert.deepEqual(periodCounts(graph, { "30d": [1, 0, 0, 0] }, "30d"), [1, 0, 0, 0]);
  assert.deepEqual(periodCounts(graph, { "30d": [1] }, "30d"), [50, 30, 10, 2]);
});

test("sizes grow with listens, silent artists stay dots", () => {
  const s = pointSizes([100, 25, 0]);
  assert.equal(s[0], 26);
  assert.ok(s[1] > 3 && s[1] < 26);
  assert.equal(s[2], 3);
});

test("hidden link kinds are transparent", () => {
  const { links, colors } = linkArrays(graph, new Set(["genre"]));
  assert.deepEqual([...links], [0, 1, 0, 1, 1, 2]);
  assert.ok(colors[3] > 0);
  assert.equal(colors[7], 0);
  assert.equal(colors[11], 0);
});

test("neighbours rank relations above genre resemblance and respect the shown kinds", () => {
  const n = neighbours(graph, 1, all);
  assert.deepEqual(n.map((x) => x.index), [0, 2]);
  assert.deepEqual(n[0].kinds.sort(), ["collab", "genre"]);
  assert.deepEqual(neighbours(graph, 1, new Set(["genre"])).map((x) => x.index), [0]);
  assert.deepEqual(linksOf(graph, 1, new Set(["similar"])), [2]);
});

test("search folds accents and puts name starts first", () => {
  assert.equal(fold("Angèle "), "angele");
  assert.deepEqual(searchNodes(graph, "ang"), [0]);
  assert.deepEqual(searchNodes(graph, "thief"), [2]);
  assert.deepEqual(searchNodes(graph, ""), []);
});
