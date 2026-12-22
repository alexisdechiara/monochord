import { test } from "node:test";
import assert from "node:assert/strict";
import { EDGE_KINDS, type EdgeKind, type GraphEdge, type GraphNode } from "./artist-graph-types.ts";
import { artistPath } from "./relations-path.ts";

const ALL: ReadonlySet<EdgeKind> = new Set(EDGE_KINDS);
const node = (id: string, genres: string[] = []): GraphNode => ({
  id, name: id, listens: 10, genres, themes: [], c: 0, x: 0, y: 0, first: 0,
});
const edge = (a: number, b: number, kind: EdgeKind, w = 1): GraphEdge => [a, b, EDGE_KINDS.indexOf(kind), w];
const nodes = ["a", "b", "c", "d", "e"].map((id) => node(id, id === "a" || id === "b" ? ["pop", id] : []));

test("the way goes through the fewest artists", () => {
  const graph = { nodes, edges: [edge(0, 1, "similar"), edge(1, 2, "similar"), edge(2, 3, "similar"), edge(0, 4, "similar"), edge(4, 3, "similar")] };
  assert.deepEqual(artistPath(graph, 0, 3, ALL)?.nodes, [0, 4, 3]);
  assert.deepEqual(artistPath(graph, 3, 0, ALL)?.nodes, [3, 4, 0]);
});

test("one shared genre is shorter than a detour, firm links win between equals", () => {
  const direct = { nodes, edges: [edge(0, 1, "genre", 0.1), edge(0, 2, "member"), edge(2, 1, "member")] };
  assert.deepEqual(artistPath(direct, 0, 1, ALL)?.nodes, [0, 1]);
  const equal = { nodes, edges: [edge(0, 2, "genre"), edge(2, 1, "genre"), edge(0, 3, "collab"), edge(3, 1, "session")] };
  assert.deepEqual(artistPath(equal, 0, 1, ALL)?.nodes, [0, 3, 1]);
});

test("each step says what ties the two artists, firmest first, and the genres they share", () => {
  const graph = { nodes, edges: [edge(0, 1, "genre"), edge(1, 0, "session"), edge(0, 1, "collab")] };
  assert.deepEqual(artistPath(graph, 0, 1, ALL)?.steps, [{ kinds: ["collab", "session", "genre"], genres: ["pop"] }]);
  assert.deepEqual(artistPath(graph, 0, 1, new Set(["session"]))?.steps, [{ kinds: ["session"], genres: [] }]);
});

test("no way: hidden links, no link at all, the same artist, an unknown one", () => {
  const graph = { nodes, edges: [edge(0, 1, "genre")] };
  assert.equal(artistPath(graph, 0, 1, new Set(["collab"])), null);
  assert.equal(artistPath(graph, 0, 2, ALL), null);
  assert.equal(artistPath(graph, 0, 0, ALL), null);
  assert.equal(artistPath(graph, 0, 99, ALL), null);
});
