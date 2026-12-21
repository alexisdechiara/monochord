// Run with: npm run test:unit   (node --test, native TypeScript)
import test from "node:test";
import assert from "node:assert/strict";
import {
  buildArtistGraph,
  EDGE_KINDS,
  featPairs,
  graphArtists,
  listensSince,
  pairWeights,
  sessionPairs,
  SESSION_GAP_S,
  type ArtistSource,
  type GraphArtist,
} from "./artist-graph-core.ts";
import { isUnlinked, nodeRadius } from "./artist-graph-types.ts";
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
    artists.map((a) => [a.mbid, a.name, a.listens, a.first]),
    [
      ["a", "A", 4, 7],
      ["b", "A feat. B", 3, 7],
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
  const artists: GraphArtist[] = [
    { mbid: "r1", name: "Rock 1", listens: 50, first: 100 },
    { mbid: "r2", name: "Rock 2", listens: 40, first: 200 },
    { mbid: "r3", name: "Rock 3", listens: 30, first: 300 },
    { mbid: "j1", name: "Jazz 1", listens: 20, first: 400 },
    { mbid: "j2", name: "Jazz 2", listens: 10, first: 500 },
    { mbid: "lone", name: "Lone", listens: 5, first: 600 },
  ];
  const sources = new Map<string, ArtistSource>([
    [
      "r1",
      src([["rock", 5], ["indie rock", 2]], {
        tags: [["rock", 5], ["political", 3], ["french", 1]],
        begin: 1994,
        country: "FR",
      }),
    ],
    ["r2", src([["rock", 3]], { tags: [["rock", 3], ["political", 1]], rels: [["r3", "member"]] })],
    ["r3", src([["rock", 2], ["indie rock", 2]])],
    ["j1", src([["jazz", 4]], { similar: [["j2", 0.8], ["unknown", 0.9]] })],
    ["j2", src([["jazz", 2], ["bebop", 1]])],
  ]);
  const feats = new Map([["j1|r1", 3]]);
  const g = buildArtistGraph(artists, sources, feats, 123);

  assert.equal(g.v, 2);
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
  assert.ok(isUnlinked(g, c("lone")));
  assert.ok(!isUnlinked(g, c("r1")));
  // Each galaxy knows its most played artists; an artist keeps its year, country and first listen.
  assert.deepEqual(g.communities[c("r1")].lead.map((i) => g.nodes[i].id), ["r1", "r2", "r3"]);
  assert.deepEqual(g.communities[c("j1")].lead.map((i) => g.nodes[i].id), ["j1", "j2"]);
  assert.deepEqual([g.nodes[0].begin, g.nodes[0].country, g.nodes[0].first], [1994, "FR", 100]);
  assert.equal(g.nodes[1].begin, undefined);
  // Positions come later, from the layout.
  assert.deepEqual([g.nodes[0].x, g.nodes[0].y, g.unit], [0, 0, 0]);
  assert.equal(g.communities[c("r1")].label, "rock");
  assert.equal(g.communities[c("j1")].label, "jazz");
  assert.equal(c("r1"), 0); // biggest audience first

  // Themes: non-genre tags, kept when two artists share them.
  assert.deepEqual(g.nodes[0].themes, ["political", "french"]);
  assert.deepEqual(g.nodes[0].genres, ["rock", "indie rock"]);
  assert.deepEqual(g.themes, [["political", 2]]);
});

test("buildArtistGraph is deterministic", () => {
  const artists = Array.from({ length: 30 }, (_, i) => ({ mbid: `a${i}`, name: `A${i}`, listens: 100 - i, first: i }));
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
  const g = buildArtistGraph([{ mbid: "a", name: "A", listens: 1, first: 0 }], new Map(), new Map(), 0);
  assert.equal(g.edges.length, 0);
  assert.deepEqual(g.communities, [{ label: "", size: 1, listens: 1, lead: [0], unlinked: true }]);
});

test("similar artists are read against each list's own best score, the closest few kept", () => {
  const artists: GraphArtist[] = Array.from({ length: 9 }, (_, i) => ({ mbid: `a${i}`, name: `A${i}`, listens: 90 - i, first: 0 }));
  // ListenBrainz scores are raw counts: 400, 350… down to 50 for a1…a8.
  const similar = artists.slice(1).map((a, i) => [a.mbid, 400 - i * 50] as [string, number]);
  const g = buildArtistGraph(artists, new Map([["a0", src([], { similar: [...similar, ["elsewhere", 900]] })]]), new Map(), 0);
  const weights = g.edges.filter((e) => EDGE_KINDS[e[2]] === "similar").map((e) => [e[1], e[3]]);
  // The artist outside the graph sets the scale but makes no link; six neighbours at most.
  assert.deepEqual(weights.map(([j]) => j), [1, 2, 3, 4, 5, 6]);
  assert.equal(weights[0][1], Math.round(Math.sqrt(400 / 900) * 1000) / 1000);
  assert.ok(weights[5][1] < weights[0][1]);
});

test("sessionPairs links artists played close together again and again, not by chance", () => {
  const artists: GraphArtist[] = ["a", "b", "c", "d", "e"].map((mbid) => ({ mbid, name: mbid, listens: 10, first: 0 }));
  const listens: StoredListen[] = [];
  let ts = 1_000_000;
  const session = (...credits: string[][]) => {
    ts += SESSION_GAP_S + 600;
    for (const mbids of credits) listens.push(l((ts += 200), mbids.join(" & "), mbids));
  };
  // a and b meet in three sessions; c is with a once; d and e share one track (a collaboration, not a session link).
  session(["a"], ["b"], ["a"]);
  session(["b"], ["x"], ["a"]);
  session(["a"], ["b"]);
  session(["a"], ["c"]);
  session(["d", "e"], ["d", "e"]);
  session(["d", "e"]);
  // Filler sessions, so meeting three times is far more than chance.
  for (let i = 0; i < 30; i++) session(["x"], ["y"]);
  listens.reverse(); // the history is newest first
  const pairs = sessionPairs(listens, artists);
  assert.deepEqual([...pairs.keys()], ["a|b"]);
  // Cosine over sessions: together 3 times, a in 4 sessions, b in 3.
  assert.equal(pairs.get("a|b"), Math.round((3 / Math.sqrt(4 * 3)) * 1000) / 1000);
  assert.deepEqual(sessionPairs(listens, artists), pairs);
  assert.equal(sessionPairs([], artists).size, 0);
});

test("sessionPairs keeps each artist's closest few and ignores a pause between two listens", () => {
  const ids = ["hub", "n1", "n2", "n3", "n4", "n5"];
  const artists: GraphArtist[] = ids.map((mbid) => ({ mbid, name: mbid, listens: 10, first: 0 }));
  const listens: StoredListen[] = [];
  let ts = 5_000_000;
  const session = (...credits: string[]) => {
    ts += SESSION_GAP_S + 600;
    for (const mbid of credits) listens.push(l((ts += 200), mbid, [mbid]));
  };
  // The hub meets n1 five times, n2 four times… n5 once.
  ["n1", "n2", "n3", "n4", "n5"].forEach((mbid, i) => {
    for (let k = 0; k < 5 - i; k++) session("hub", mbid);
  });
  for (let i = 0; i < 200; i++) session("x", "y");
  // Two listens an hour apart are two sessions: no link between n4 and n5 here.
  ts += SESSION_GAP_S + 600;
  listens.push(l(ts, "n4", ["n4"]), l(ts + 3600, "n5", ["n5"]), l(ts + 9000, "n4", ["n4"]), l(ts + 12600, "n5", ["n5"]));
  listens.reverse();
  const pairs = sessionPairs(listens, artists);
  // n1…n4 each keep the hub among their closest; n5 met it only once.
  assert.deepEqual([...pairs.keys()].sort(), ["hub|n1", "hub|n2", "hub|n3", "hub|n4"]);
  assert.ok(pairs.get("hub|n1")! > pairs.get("hub|n4")!);
});

test("session links join artists no catalogue knows, and count in the galaxies", () => {
  const artists: GraphArtist[] = ["p", "q", "r"].map((mbid, i) => ({ mbid, name: mbid, listens: 9 - i, first: 0 }));
  const g = buildArtistGraph(artists, new Map(), new Map(), 0, new Map([["p|q", 0.6]]));
  assert.deepEqual(g.edges, [[0, 1, EDGE_KINDS.indexOf("session"), 0.6]]);
  assert.equal(g.nodes[0].c, g.nodes[1].c);
  // No genre to name it: the page names it after its lead artist.
  assert.deepEqual(g.communities[0], { label: "", size: 2, listens: 17, lead: [0, 1] });
  assert.ok(isUnlinked(g, g.nodes[2].c));
  assert.ok(!isUnlinked(g, 0));
});

test("two galaxies never share a name", () => {
  // Three groups of six that all hear "pop" first; each artist's nearest genre neighbours are its own group.
  const groups: [string, [string, number][]][] = [
    ["a", [["pop", 5], ["rock", 4]]],
    ["b", [["pop", 5], ["jazz", 4]]],
    ["c", [["pop", 5]]],
  ];
  const artists: GraphArtist[] = [];
  const sources = new Map<string, ArtistSource>();
  groups.forEach(([prefix, genres], gi) => {
    for (let i = 0; i < 6; i++) {
      artists.push({ mbid: `${prefix}${i}`, name: `${prefix}${i}`, listens: 300 - gi * 100 - i, first: 0 });
      sources.set(`${prefix}${i}`, src(genres));
    }
  });
  const g = buildArtistGraph(artists, sources, new Map(), 0);
  // The second takes its next genre; the third has none left and stays unnamed (the page names it after its lead artist).
  assert.deepEqual(g.communities.map((c) => [c.label, c.size]), [["pop", 6], ["pop · jazz", 6], ["", 6]]);
  assert.ok(g.communities.every((c) => !c.unlinked));
  assert.equal(g.nodes[g.communities[2].lead[0]].id, "c0");
});

test("pairWeights adds up the kinds of link of a pair by their strength", () => {
  const pairs = pairWeights([
    [0, 1, 0, 0.5],
    [0, 1, 2, 1],
    [1, 2, 4, 0.4],
  ]);
  assert.equal(pairs.size, 2);
  assert.ok(Math.abs(pairs.get("0|1")!.weight - (0.6 * 0.5 + 1.2)) < 1e-9);
  assert.ok(Math.abs(pairs.get("1|2")!.weight - 0.9 * 0.4) < 1e-9);
});

test("nodeRadius follows the square root of listens, with a floor", () => {
  assert.equal(nodeRadius(100, 100, 50), 50);
  assert.equal(nodeRadius(0, 100, 50), 8);
  assert.ok(Math.abs(nodeRadius(25, 100, 50) - 50 * (0.16 + 0.84 * 0.5)) < 1e-9);
  assert.equal(nodeRadius(5, 0, 50), 8);
});

test("listensSince counts listens per node from a date", () => {
  const graph = { nodes: [{ id: "a" }, { id: "b" }] as never };
  const counts = listensSince(graph, [l(30, "x", ["a", "b"]), l(20, "x", ["a"]), l(10, "x", ["b"])], 15);
  assert.deepEqual(counts, [2, 1]);
});
