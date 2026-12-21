// Run with: npm run test:unit   (node --test, native TypeScript)
import test from "node:test";
import assert from "node:assert/strict";
import { buildArtistGraph, type ArtistGraph, type ArtistSource, type GraphArtist } from "./artist-graph-core.ts";
import { GRAPH_SPACE, isUnlinked, nodeRadius } from "./artist-graph-types.ts";
import { layoutArtistGraph, layoutArtistGraphAsync, layoutPositions } from "./artist-graph-layout.ts";

const GENRES = ["rock", "jazz", "rap"];

/** Three genre groups of `per` artists, two artists linking rock and jazz, and two artists linked to nothing. */
function sample(per = 14, extra: string[] = []): ArtistGraph {
  const artists: GraphArtist[] = [];
  const sources = new Map<string, ArtistSource>();
  GENRES.forEach((genre, gi) => {
    for (let i = 0; i < per; i++) {
      const mbid = `${genre}-${i}`;
      artists.push({ mbid, name: mbid, listens: 400 - gi * 90 - i * 11, first: 0 });
      sources.set(mbid, {
        name: null,
        genres: [[genre, 5], [`${genre} ${i % 3}`, 2]],
        tags: [],
        rels: [],
        similar: [],
        at: 0,
      });
    }
  });
  for (const mbid of extra) {
    artists.push({ mbid, name: mbid, listens: 20, first: 0 });
    sources.set(mbid, { name: null, genres: [["rock", 4]], tags: [], rels: [], similar: [], at: 0 });
  }
  artists.push({ mbid: "lone-1", name: "lone-1", listens: 12, first: 0 }, { mbid: "lone-2", name: "lone-2", listens: 6, first: 0 });
  artists.sort((a, b) => b.listens - a.listens);
  return buildArtistGraph(artists, sources, new Map([["jazz-0|rock-0", 4]]), 1);
}

const top = (g: ArtistGraph) => Math.max(...g.nodes.map((n) => n.listens));
const linked = (g: ArtistGraph) => g.nodes.filter((n) => !isUnlinked(g, n.c));

test("the layout puts every linked artist in the square, without two points overlapping", () => {
  const g = sample();
  const scale = layoutArtistGraph(g);
  assert.ok(scale > 0);
  assert.ok(g.unit >= 30 && g.unit <= 92, `unit ${g.unit}`);
  const nodes = linked(g);
  assert.equal(nodes.length, 42);
  for (const n of nodes) {
    const r = nodeRadius(n.listens, top(g), g.unit);
    assert.ok(n.x - r >= 0 && n.x + r <= GRAPH_SPACE, `${n.id} x ${n.x}`);
    assert.ok(n.y - r >= 0 && n.y + r <= GRAPH_SPACE, `${n.id} y ${n.y}`);
  }
  for (let i = 0; i < nodes.length; i++)
    for (let j = i + 1; j < nodes.length; j++) {
      const d = Math.hypot(nodes[i].x - nodes[j].x, nodes[i].y - nodes[j].y);
      const room = nodeRadius(nodes[i].listens, top(g), g.unit) + nodeRadius(nodes[j].listens, top(g), g.unit);
      assert.ok(d >= room, `${nodes[i].id} and ${nodes[j].id} overlap: ${d.toFixed(1)} < ${room.toFixed(1)}`);
    }
  // The map's box is centred in the square.
  const xs = nodes.map((n) => n.x), ys = nodes.map((n) => n.y);
  assert.ok(Math.abs((Math.min(...xs) + Math.max(...xs)) / 2 - GRAPH_SPACE / 2) < 1);
  assert.ok(Math.abs((Math.min(...ys) + Math.max(...ys)) / 2 - GRAPH_SPACE / 2) < 1);
  // Artists linked to nothing are left to the page.
  for (const n of g.nodes.filter((n) => isUnlinked(g, n.c))) assert.deepEqual([n.x, n.y], [0, 0]);
});

test("the same data always gives the same map, in one go or in chunks", async () => {
  const one = sample();
  const two = sample();
  layoutArtistGraph(one);
  await layoutArtistGraphAsync(two);
  assert.deepEqual(one.nodes.map((n) => [n.x, n.y]), two.nodes.map((n) => [n.x, n.y]));
  assert.equal(one.unit, two.unit);
});

test("artists of a galaxy sit together, apart from the other galaxies", () => {
  const g = sample();
  layoutArtistGraph(g);
  const nodes = linked(g);
  let inside = 0, insideN = 0, across = 0, acrossN = 0;
  for (let i = 0; i < nodes.length; i++)
    for (let j = i + 1; j < nodes.length; j++) {
      const d = Math.hypot(nodes[i].x - nodes[j].x, nodes[i].y - nodes[j].y);
      if (nodes[i].c === nodes[j].c) {
        inside += d;
        insideN++;
      } else {
        across += d;
        acrossN++;
      }
    }
  assert.ok(inside / insideN < 0.6 * (across / acrossN), `${inside / insideN} vs ${across / acrossN}`);
  // The long side is horizontal.
  const xs = nodes.map((n) => n.x), ys = nodes.map((n) => n.y);
  assert.ok(Math.max(...xs) - Math.min(...xs) >= Math.max(...ys) - Math.min(...ys) - 1);
});

test("a later layout starts from the previous one: the map only shifts when an artist comes in", () => {
  const before = sample();
  const scale = layoutArtistGraph(before);
  const previous = { positions: layoutPositions(before), scale };
  assert.equal(previous.positions.size, 42);
  assert.ok(!previous.positions.has("lone-1"));

  const after = sample(14, ["newcomer"]);
  layoutArtistGraph(after, previous);
  const moved = linked(after)
    .filter((n) => previous.positions.has(n.id))
    .map((n) => Math.hypot(n.x - previous.positions.get(n.id)![0], n.y - previous.positions.get(n.id)![1]));
  const mean = moved.reduce((t, d) => t + d, 0) / moved.length;
  // Far less than the size of the map (a fresh layout of other data would be anywhere).
  assert.ok(mean < GRAPH_SPACE * 0.06, `mean shift ${mean.toFixed(0)}`);
  // The newcomer lands in its galaxy, not in a corner.
  const comer = after.nodes.find((n) => n.id === "newcomer")!;
  const mates = after.nodes.filter((n) => n.c === comer.c && n.id !== "newcomer");
  const cx = mates.reduce((t, n) => t + n.x, 0) / mates.length;
  const cy = mates.reduce((t, n) => t + n.y, 0) / mates.length;
  assert.ok(Math.hypot(comer.x - cx, comer.y - cy) < GRAPH_SPACE * 0.25);
});

test("a previous layout that knows too few artists is not reused", () => {
  const fresh = sample();
  layoutArtistGraph(fresh);
  const other = sample();
  layoutArtistGraph(other, { positions: new Map([["rock-0", [10, 10]]]), scale: 3 });
  assert.deepEqual(other.nodes.map((n) => [n.x, n.y]), fresh.nodes.map((n) => [n.x, n.y]));
});

test("a graph without any link has nothing to place", () => {
  const g = buildArtistGraph(
    [
      { mbid: "a", name: "A", listens: 3, first: 0 },
      { mbid: "b", name: "B", listens: 2, first: 0 },
    ],
    new Map(),
    new Map(),
    0,
  );
  assert.equal(layoutArtistGraph(g), 0);
  assert.deepEqual(g.nodes.map((n) => [n.x, n.y]), [[0, 0], [0, 0]]);
  assert.ok(g.unit > 0);
  assert.equal(layoutPositions(g).size, 0);
});

test("two linked artists alone still get two distinct places", () => {
  const g = buildArtistGraph(
    [
      { mbid: "a", name: "A", listens: 30, first: 0 },
      { mbid: "b", name: "B", listens: 20, first: 0 },
    ],
    new Map(),
    new Map([["a|b", 5]]),
    0,
  );
  layoutArtistGraph(g);
  const [a, b] = g.nodes;
  assert.ok(Number.isFinite(a.x + a.y + b.x + b.y));
  assert.ok(Math.hypot(a.x - b.x, a.y - b.y) >= nodeRadius(30, 30, g.unit) + nodeRadius(20, 30, g.unit));
});
