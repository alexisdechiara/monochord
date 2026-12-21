/**
 * The owner's artist graph (the Relations page): which artists it holds,
 * how they are linked, and which "galaxy" (community) each belongs to.
 * Pure and unit-tested; `lib/artist-graph.ts` gathers the sources and
 * stores the result, `lib/artist-graph-layout.ts` places the artists.
 *
 * Links:
 * - genre: each artist is linked to its few nearest neighbours by
 *   MusicBrainz genres (cosine similarity of vote-weighted vectors), so
 *   artists sharing "rock" don't all link to each other;
 * - collab: MusicBrainz "collaboration" relations, plus artists credited
 *   together on listens of the owner's history (featurings);
 * - member: MusicBrainz "member of band" relations;
 * - similar: ListenBrainz similar artists, both ends in the graph, each
 *   artist keeping its closest few;
 * - session: artists the owner plays close together, again and again
 *   (`sessionPairs`), from the history alone. It links the artists no
 *   catalogue knows anything about.
 *
 * Themes are MusicBrainz tags that aren't genres ("political", "french",
 * "love songs"…): shown as a filter, not as links.
 */
import Graph from "graphology";
import louvain from "graphology-communities-louvain";
import type { StoredListen } from "./listen-history-core.ts";
import {
  EDGE_KINDS,
  type ArtistGraph,
  type ArtistSource,
  type Community,
  type EdgeKind,
  type GraphArtist,
  type GraphEdge,
  type GraphNode,
} from "./artist-graph-types.ts";

export { EDGE_KINDS };
export type { ArtistGraph, ArtistSource, Community, EdgeKind, GraphArtist, GraphEdge, GraphNode };

/** Neighbours per artist on genre links. */
const GENRE_NEIGHBOURS = 4;
/** Below this cosine similarity, no genre link. */
const GENRE_MIN_SIMILARITY = 0.3;
/** A genre held by more artists than this doesn't make pairs (too broad to discriminate). */
const GENRE_MAX_POSTING = 600;
/** Similar artists each artist keeps, among those in the graph. */
const SIMILAR_NEIGHBOURS = 6;

/** Listens further apart than this belong to two listening sessions. */
export const SESSION_GAP_S = 30 * 60;
/** "Close together" = within this many following listens of the same session. */
const SESSION_WINDOW = 5;
/** Sessions two artists must share before they count as played together. */
const SESSION_MIN_TOGETHER = 2;
/** Below this cosine similarity over sessions, no link. */
const SESSION_MIN_SCORE = 0.15;
/** …and they must meet at least this many times more often than chance would have it. */
const SESSION_MIN_LIFT = 2;
/** Session links each artist keeps. */
const SESSION_NEIGHBOURS = 3;

/**
 * How much each kind of link counts when artists are grouped into
 * galaxies and placed on the map: a band and its members hold tighter
 * than two artists who merely share a genre.
 */
export const KIND_STRENGTH: Record<EdgeKind, number> = {
  genre: 0.6,
  collab: 1,
  member: 1.2,
  similar: 0.8,
  session: 0.9,
};

/**
 * Artists of the graph: every MBID credited on at least `minListens`
 * listens (each credited artist of a listen counts it), most played
 * first, at most `max`. The name is the credit of a listen where the
 * artist is alone, else the credit as heard.
 */
export function graphArtists(listens: StoredListen[], minListens = 3, max = 3000): GraphArtist[] {
  const rows = new Map<string, { name: string; solo: boolean; listens: number; first: number }>();
  for (const l of listens) {
    const solo = l.artistMbids.length === 1;
    for (const mbid of new Set(l.artistMbids)) {
      const row = rows.get(mbid);
      if (row) {
        row.listens++;
        if (l.ts < row.first) row.first = l.ts;
        if (solo && !row.solo) {
          row.name = l.artist;
          row.solo = true;
        }
      } else rows.set(mbid, { name: l.artist, solo, listens: 1, first: l.ts });
    }
  }
  return [...rows.entries()]
    .filter(([, r]) => r.listens >= minListens)
    .sort((a, b) => b[1].listens - a[1].listens || a[0].localeCompare(b[0]))
    .slice(0, max)
    .map(([mbid, r]) => ({ mbid, name: r.name, listens: r.listens, first: r.first }));
}

/** Artists credited together on the same listens: "a|b" (sorted) → listens. */
export function featPairs(listens: StoredListen[]): Map<string, number> {
  const pairs = new Map<string, number>();
  for (const l of listens) {
    const ids = [...new Set(l.artistMbids)].sort();
    for (let i = 0; i < ids.length; i++)
      for (let j = i + 1; j < ids.length; j++) {
        const k = `${ids[i]}|${ids[j]}`;
        pairs.set(k, (pairs.get(k) ?? 0) + 1);
      }
  }
  return pairs;
}

/**
 * Artists the owner plays close together: "a|b" (sorted MBIDs) → score
 * 0-1. The history is cut into sessions (a pause over `SESSION_GAP_S`
 * ends one); two different artists meet when one follows the other
 * within a few listens, counted once per session. The score is the
 * cosine similarity of the two artists over sessions; a pair is kept
 * when it met at least twice, clearly more often than chance, and is
 * among the closest few of one of its two artists, so an artist played
 * all day doesn't end up linked to everyone. Artists credited on the same
 * listen don't count here: that is a collaboration.
 */
export function sessionPairs(listens: StoredListen[], artists: GraphArtist[]): Map<string, number> {
  const n = artists.length;
  const out = new Map<string, number>();
  if (n < 2) return out;
  const index = new Map(artists.map((a, i) => [a.mbid, i]));
  const sessionsOf = new Int32Array(n);
  const lastSession = new Int32Array(n).fill(-1);
  /** a * n + b (a < b) → sessions together; `seen` holds the pairs of the session being read. */
  const together = new Map<number, number>();
  const seen = new Set<number>();
  let recent: number[][] = [];
  let session = 0;
  let prevTs = Number.NEGATIVE_INFINITY;
  // The history is newest first: walk it backwards, in the order it was played.
  for (let i = listens.length - 1; i >= 0; i--) {
    const l = listens[i];
    if (l.ts - prevTs > SESSION_GAP_S) {
      session++;
      recent = [];
      seen.clear();
    }
    prevTs = l.ts;
    const ids: number[] = [];
    for (const mbid of l.artistMbids) {
      const a = index.get(mbid);
      if (a !== undefined && !ids.includes(a)) ids.push(a);
    }
    for (const a of ids) {
      if (lastSession[a] !== session) {
        lastSession[a] = session;
        sessionsOf[a]++;
      }
    }
    for (const earlier of recent) {
      for (const a of earlier) {
        if (ids.includes(a)) continue;
        for (const b of ids) {
          if (earlier.includes(b)) continue;
          const key = a < b ? a * n + b : b * n + a;
          if (seen.has(key)) continue;
          seen.add(key);
          together.set(key, (together.get(key) ?? 0) + 1);
        }
      }
    }
    recent.push(ids);
    if (recent.length > SESSION_WINDOW) recent.shift();
  }

  const candidates: [number, number, number][] = [];
  for (const [key, times] of together) {
    if (times < SESSION_MIN_TOGETHER) continue;
    const a = Math.floor(key / n);
    const b = key % n;
    const expected = (sessionsOf[a] * sessionsOf[b]) / session;
    if (times < SESSION_MIN_LIFT * expected) continue;
    const score = times / Math.sqrt(sessionsOf[a] * sessionsOf[b]);
    if (score >= SESSION_MIN_SCORE) candidates.push([a, b, Math.min(1, score)]);
  }
  // Strongest first: a pair is kept while one of its artists still has room.
  candidates.sort((p, q) => q[2] - p[2] || p[0] - q[0] || p[1] - q[1]);
  const kept = new Int32Array(n);
  for (const [a, b, score] of candidates) {
    if (kept[a] >= SESSION_NEIGHBOURS && kept[b] >= SESSION_NEIGHBOURS) continue;
    kept[a]++;
    kept[b]++;
    const [x, y] = artists[a].mbid < artists[b].mbid ? [a, b] : [b, a];
    out.set(`${artists[x].mbid}|${artists[y].mbid}`, Math.round(score * 1000) / 1000);
  }
  return out;
}

const norm = (s: string) => s.trim().toLowerCase();

/** Vote-weighted, unit-length genre vector. */
function genreVector(src: ArtistSource | undefined): Map<string, number> {
  const v = new Map<string, number>();
  for (const [g, n] of src?.genres ?? []) {
    const k = norm(g);
    v.set(k, (v.get(k) ?? 0) + Math.log1p(Math.max(1, n)));
  }
  const len = Math.hypot(...v.values());
  if (len > 0) for (const [k, x] of v) v.set(k, x / len);
  return v;
}

/** Mulberry32: a seeded generator, so communities are the same for the same data. */
export function seeded(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Top entries of a [name, votes] list, names lower-cased, ties by name. */
function topNames(list: [string, number][], n: number, keep: (name: string) => boolean = () => true): string[] {
  return [...list]
    .map(([name, votes]) => [norm(name), votes] as const)
    .filter(([name]) => name && keep(name))
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .filter(([name], i, all) => all.findIndex(([o]) => o === name) === i)
    .slice(0, n)
    .map(([name]) => name);
}

/**
 * One weight per linked pair, every kind of link added up by its
 * strength: what the galaxies and the map are computed from.
 */
export function pairWeights(edges: readonly GraphEdge[]): Map<string, { a: number; b: number; weight: number }> {
  const pairs = new Map<string, { a: number; b: number; weight: number }>();
  for (const [a, b, k, w] of edges) {
    const kind = EDGE_KINDS[k];
    if (!kind) continue;
    const key = `${a}|${b}`;
    const pair = pairs.get(key);
    if (pair) pair.weight += KIND_STRENGTH[kind] * w;
    else pairs.set(key, { a, b, weight: KIND_STRENGTH[kind] * w });
  }
  return pairs;
}

/**
 * Build the graph. `feats` comes from `featPairs`, `together` from
 * `sessionPairs`. Positions (`x`, `y`) and `unit` are left at 0:
 * `layoutArtistGraph` fills them in.
 */
export function buildArtistGraph(
  artists: GraphArtist[],
  sources: ReadonlyMap<string, ArtistSource>,
  feats: ReadonlyMap<string, number>,
  builtAt: number,
  together: ReadonlyMap<string, number> = new Map(),
): ArtistGraph {
  const index = new Map(artists.map((a, i) => [a.mbid, i]));
  // Every genre name seen anywhere: a tag with one of these names is a genre, not a theme.
  const genreNames = new Set<string>();
  for (const s of sources.values()) for (const [g] of s.genres) genreNames.add(norm(g));
  const isTheme = (tag: string) => !genreNames.has(tag) && !/^\d+$/.test(tag) && tag.length <= 40;

  const nodes: GraphNode[] = artists.map((a) => {
    const src = sources.get(a.mbid);
    const node: GraphNode = {
      id: a.mbid,
      name: src?.name || a.name,
      listens: a.listens,
      genres: topNames(src?.genres ?? [], 3),
      themes: topNames(src?.tags ?? [], 5, isTheme),
      c: 0,
      x: 0,
      y: 0,
      first: a.first,
    };
    if (typeof src?.begin === "number") node.begin = src.begin;
    if (src?.country) node.country = src.country;
    return node;
  });

  // One edge per (pair, kind), strongest weight kept.
  const edgeMap = new Map<string, GraphEdge>();
  const addEdge = (a: number | undefined, b: number | undefined, kind: EdgeKind, w: number) => {
    if (a === undefined || b === undefined || a === b) return;
    const [x, y] = a < b ? [a, b] : [b, a];
    const k = EDGE_KINDS.indexOf(kind);
    const key = `${x}|${y}|${k}`;
    const cur = edgeMap.get(key);
    const weight = Math.round(Math.min(1, Math.max(0, w)) * 1000) / 1000;
    if (weight > 0 && (!cur || cur[3] < weight)) edgeMap.set(key, [x, y, k, weight]);
  };

  // Genre neighbours, through an inverted index: only pairs sharing a genre are compared.
  const vectors = artists.map((a) => genreVector(sources.get(a.mbid)));
  const postings = new Map<string, number[]>();
  vectors.forEach((v, i) => {
    for (const g of v.keys()) {
      const list = postings.get(g);
      if (list) list.push(i);
      else postings.set(g, [i]);
    }
  });
  for (let i = 0; i < vectors.length; i++) {
    const dots = new Map<number, number>();
    for (const [g, x] of vectors[i]) {
      const list = postings.get(g)!;
      if (list.length > GENRE_MAX_POSTING) continue;
      for (const j of list) if (j !== i) dots.set(j, (dots.get(j) ?? 0) + x * vectors[j].get(g)!);
    }
    [...dots.entries()]
      .filter(([, s]) => s >= GENRE_MIN_SIMILARITY)
      .sort((a, b) => b[1] - a[1] || a[0] - b[0])
      .slice(0, GENRE_NEIGHBOURS)
      .forEach(([j, s]) => addEdge(i, j, "genre", s));
  }

  for (const a of artists) {
    const src = sources.get(a.mbid);
    if (!src) continue;
    const i = index.get(a.mbid);
    for (const [other, kind] of src.rels) addEdge(i, index.get(other), kind, 1);
    // ListenBrainz scores have no fixed scale: each list is read against its own best score.
    const top = Math.max(0, ...src.similar.map(([, score]) => score));
    if (top <= 0) continue;
    src.similar
      .map(([other, score]) => [index.get(other), Math.sqrt(Math.max(0, score) / top)] as const)
      .filter((row): row is readonly [number, number] => row[0] !== undefined && row[0] !== i)
      .sort((p, q) => q[1] - p[1] || p[0] - q[0])
      .slice(0, SIMILAR_NEIGHBOURS)
      .forEach(([j, w]) => addEdge(i, j, "similar", w));
  }
  for (const [pair, n] of feats) {
    const [a, b] = pair.split("|");
    addEdge(index.get(a), index.get(b), "collab", Math.min(1, 0.5 + n / 20));
  }
  for (const [pair, score] of together) {
    const [a, b] = pair.split("|");
    addEdge(index.get(a), index.get(b), "session", score);
  }
  const edges = [...edgeMap.values()].sort((p, q) => p[0] - q[0] || p[1] - q[1] || p[2] - q[2]);

  // Galaxies: Louvain over every link, weighted by kind.
  const g = new Graph({ type: "undirected", multi: false });
  nodes.forEach((_, i) => g.addNode(String(i)));
  for (const { a, b, weight } of pairWeights(edges).values()) g.addEdge(String(a), String(b), { weight });
  const raw = edges.length ? louvain(g, { rng: seeded(42), getEdgeWeight: "weight" }) : {};
  // Renumber: biggest audience first; isolated artists share one "unlinked" group.
  const groups = new Map<string, number[]>();
  nodes.forEach((_, i) => {
    const key = g.degree(String(i)) === 0 ? "isolated" : String(raw[String(i)] ?? "isolated");
    const list = groups.get(key);
    if (list) list.push(i);
    else groups.set(key, [i]);
  });
  const ordered = [...groups.entries()]
    .map(([key, members]) => ({ key, members, listens: members.reduce((t, i) => t + nodes[i].listens, 0) }))
    .sort((a, b) => (a.key === "isolated" ? 1 : 0) - (b.key === "isolated" ? 1 : 0) || b.listens - a.listens);

  const used = new Set<string>();
  const communities: Community[] = ordered.map(({ key, members, listens }, c) => {
    for (const i of members) nodes[i].c = c;
    // Node order is by listens already, so the first members are the most played.
    const lead = [...members].sort((p, q) => nodes[q].listens - nodes[p].listens || p - q).slice(0, 3);
    if (key === "isolated") return { label: "", size: members.length, listens, lead, unlinked: true };
    const score = new Map<string, number>();
    for (const i of members)
      nodes[i].genres.forEach((genre, rank) =>
        score.set(genre, (score.get(genre) ?? 0) + Math.sqrt(nodes[i].listens) / (rank + 1)),
      );
    const top = [...score.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([n]) => n);
    // A name already taken gets its next genres: "rock · indie rock", "rock · punk"…
    let label = top[0] ?? "";
    for (let k = 1; label && used.has(label) && k < top.length; k++) label = `${top[0]} · ${top[k]}`;
    // Every combination taken: no name rather than the same one twice.
    if (used.has(label)) label = "";
    if (label) used.add(label);
    return { label, size: members.length, listens, lead };
  });

  const themeCount = new Map<string, number>();
  for (const n of nodes) for (const t of n.themes) themeCount.set(t, (themeCount.get(t) ?? 0) + 1);
  const themes = [...themeCount.entries()]
    .filter(([, n]) => n >= 2)
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));

  return { v: 2, builtAt, nodes, edges, communities, themes, unit: 0 };
}

/** Listens per graph artist since `sinceTs` (unix s), in node order. */
export function listensSince(graph: Pick<ArtistGraph, "nodes">, listens: StoredListen[], sinceTs: number): number[] {
  const index = new Map(graph.nodes.map((n, i) => [n.id, i]));
  const counts = new Array<number>(graph.nodes.length).fill(0);
  for (const l of listens) {
    if (l.ts < sinceTs) break; // newest first
    for (const mbid of new Set(l.artistMbids)) {
      const i = index.get(mbid);
      if (i !== undefined) counts[i]++;
    }
  }
  return counts;
}
