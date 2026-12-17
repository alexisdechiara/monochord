// Run with: npm run test:unit   (node --test, native TypeScript)
import test from "node:test";
import assert from "node:assert/strict";
import {
  buildArtistGraph,
  EDGE_KINDS,
  featPairs,
  graphArtists,
  listensSince,
  type ArtistSource,
} from "./artist-graph-core.ts";
import type { StoredListen } from "./listen-history-core.ts";

function l(ts: number, artist: string, mbids: string[]): StoredListen {
  return {
    ts,
    msid: `m${ts}-${artist}`,
    track: "t",
    artist,
    release: null,
    recordingMbid: null,
    releaseMbid: null,
    releaseGroupMbid: null,
    artistMbids: mbids,
    durationMs: null,
    caaReleaseMbid: null,
    caaId: null,
  };
}

function src(genres: [string, number][], extra: Partial<ArtistSource> = {}): ArtistSource {
  return { name: null, genres, tags: genres, rels: [], similar: [], at: 0, ...extra };
}

test("graphArtists counts every credited artist and prefers a solo credit for the name", () => {
  const listens = [
    l(10, "A feat. B", ["a", "b"]),
    l(9, "A", ["a"]),
    l(8, "A feat. B", ["a", "b"]),
    l(7, "B feat. A", ["b", "a"]),
    l(6, "C", ["c"]),
  ];
  const artists = graphArtists(listens, 2);
  assert.deepEqual(
    artists.map((a) => [a.mbid, a.name, a.listens]),
    [
      ["a", "A", 4],
      ["b", "A feat. B", 3],
    ],
  );
});

test("featPairs counts artists credited together", () => {
  const pairs = featPairs([l(3, "x", ["b", "a"]), l(2, "x", ["a", "b", "c"]), l(1, "x", ["a"])]);
  assert.equal(pairs.get("a|b"), 2);
  assert.equal(pairs.get("a|c"), 1);
  assert.equal(pairs.get("b|c"), 1);
  assert.equal(pairs.size, 3);
});

test("buildArtistGraph links by genre, relations, similarity and featurings", () => {
  const artists = [
    { mbid: "r1", name: "Rock 1", listens: 50 },
    { mbid: "r2", name: "Rock 2", listens: 40 },
    { mbid: "r3", name: "Rock 3", listens: 30 },
    { mbid: "j1", name: "Jazz 1", listens: 20 },
    { mbid: "j2", name: "Jazz 2", listens: 10 },
    { mbid: "lone", name: "Lone", listens: 5 },
  ];
  const sources = new Map<string, ArtistSource>([
    ["r1", src([["rock", 5], ["indie rock", 2]], { tags: [["rock", 5], ["political", 3], ["french", 1]] })],
    ["r2", src([["rock", 3]], { tags: [["rock", 3], ["political", 1]], rels: [["r3", "member"]] })],
    ["r3", src([["rock", 2], ["indie rock", 2]])],
    ["j1", src([["jazz", 4]], { similar: [["j2", 0.8], ["unknown", 0.9]] })],
    ["j2", src([["jazz", 2], ["bebop", 1]])],
  ]);
  const feats = new Map([["j1|r1", 3]]);
  const g = buildArtistGraph(artists, sources, feats, 123);

  assert.equal(g.v, 1);
  assert.equal(g.builtAt, 123);
  assert.equal(g.nodes.length, 6);
  const kinds = (a: string, b: string) => {
    const ia = g.nodes.findIndex((n) => n.id === a);
    const ib = g.nodes.findIndex((n) => n.id === b);
    const [x, y] = ia < ib ? [ia, ib] : [ib, ia];
    return g.edges.filter((e) => e[0] === x && e[1] === y).map((e) => EDGE_KINDS[e[2]]).sort();
  };
  assert.deepEqual(kinds("r1", "r2"), ["genre"]);
  assert.deepEqual(kinds("r2", "r3"), ["genre", "member"]);
  assert.deepEqual(kinds("j1", "j2"), ["genre", "similar"]);
  assert.deepEqual(kinds("r1", "j1"), ["collab"]);
  assert.deepEqual(kinds("r1", "j2"), []);
  // An edge never points outside the graph, never twice the same kind.
  const keys = g.edges.map((e) => `${e[0]}|${e[1]}|${e[2]}`);
  assert.equal(new Set(keys).size, keys.length);
  for (const [a, b, , w] of g.edges) {
    assert.ok(a < b && b < g.nodes.length);
    assert.ok(w > 0 && w <= 1);
  }

  // Galaxies: rock and jazz apart, the lone artist last with no label.
  const c = (id: string) => g.nodes.find((n) => n.id === id)!.c;
  assert.equal(c("r1"), c("r2"));
  assert.equal(c("r1"), c("r3"));
  assert.equal(c("j1"), c("j2"));
  assert.notEqual(c("r1"), c("j1"));
  assert.equal(c("lone"), g.communities.length - 1);
  assert.equal(g.communities[c("lone")].label, "");
  assert.equal(g.communities[c("r1")].label, "rock");
  assert.equal(g.communities[c("j1")].label, "jazz");
  assert.equal(c("r1"), 0); // biggest audience first

  // Themes: non-genre tags, kept when two artists share them.
  assert.deepEqual(g.nodes[0].themes, ["political", "french"]);
  assert.deepEqual(g.nodes[0].genres, ["rock", "indie rock"]);
  assert.deepEqual(g.themes, [["political", 2]]);
});

test("buildArtistGraph is deterministic", () => {
  const artists = Array.from({ length: 30 }, (_, i) => ({ mbid: `a${i}`, name: `A${i}`, listens: 100 - i }));
  const genres = ["rock", "jazz", "rap", "pop"];
  const sources = new Map(
    artists.map((a, i) => [a.mbid, src([[genres[i % 4], 3], [genres[(i + 1) % 4], 1]])] as const),
  );
  const one = buildArtistGraph(artists, sources, new Map(), 1);
  const two = buildArtistGraph(artists, sources, new Map(), 1);
  assert.deepEqual(one, two);
  // Each artist keeps at most a few genre neighbours of its own.
  assert.ok(one.edges.length <= artists.length * 4);
});

test("buildArtistGraph without any link puts everyone in one unlabelled group", () => {
  const g = buildArtistGraph([{ mbid: "a", name: "A", listens: 1 }], new Map(), new Map(), 0);
  assert.equal(g.edges.length, 0);
  assert.deepEqual(g.communities, [{ label: "", size: 1, listens: 1 }]);
});

test("listensSince counts listens per node from a date", () => {
  const graph = { nodes: [{ id: "a" }, { id: "b" }] as never };
  const counts = listensSince(graph, [l(30, "x", ["a", "b"]), l(20, "x", ["a"]), l(10, "x", ["b"])], 15);
  assert.deepEqual(counts, [2, 1]);
});
