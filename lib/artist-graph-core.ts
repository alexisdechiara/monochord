/**
 * The owner's artist graph (the Relations page): which artists it holds,
 * how they are linked, and which "galaxy" (community) each belongs to.
 * Pure and unit-tested; `lib/artist-graph.ts` gathers the sources and
 * stores the result.
 *
 * Links:
 * - genre: each artist is linked to its few nearest neighbours by
 *   MusicBrainz genres (cosine similarity of vote-weighted vectors), so
 *   artists sharing "rock" don't all link to each other;
 * - collab: MusicBrainz "collaboration" relations, plus artists credited
 *   together on listens of the owner's history (featurings);
 * - member: MusicBrainz "member of band" relations;
 * - similar: ListenBrainz similar artists, both ends in the graph.
 *
 * Themes are MusicBrainz tags that aren't genres ("political", "french",
 * "love songs"…): shown as a filter, not as links.
 */
import Graph from "graphology";
import louvain from "graphology-communities-louvain";
import type { StoredListen } from "./listen-history-core.ts";

export const EDGE_KINDS = ["genre", "collab", "member", "similar"] as const;
export type EdgeKind = (typeof EDGE_KINDS)[number];

/** What the background job stores for one artist. */
export interface ArtistSource {
  /** MusicBrainz name. */
  name: string | null;
  /** MusicBrainz genres: [name, votes]. */
  genres: [string, number][];
  /** MusicBrainz tags (genres included): [name, votes]. */
  tags: [string, number][];
  /** Related artists from MusicBrainz: [mbid, kind]. */
  rels: [string, "collab" | "member"][];
  /** ListenBrainz similar artists: [mbid, score]. */
  similar: [string, number][];
  /** When it was fetched (unix ms). */
  at: number;
}

export interface GraphArtist {
  mbid: string;
  name: string;
  listens: number;
}

export interface GraphNode {
  /** MBID. */
  id: string;
  name: string;
  listens: number;
  /** Top genres, most voted first (at most 3). */
  genres: string[];
  /** Themes (non-genre tags), most voted first (at most 5). */
  themes: string[];
  /** Index in `communities`. */
  c: number;
}

/** [source node index, target node index, kind index in EDGE_KINDS, weight 0-1]. */
export type GraphEdge = [number, number, number, number];

export interface Community {
  /** Dominant genres, "rock" or "rock · indie rock"; "" when none. */
  label: string;
  size: number;
  listens: number;
}

export interface ArtistGraph {
  v: 1;
  builtAt: number;
  nodes: GraphNode[];
  edges: GraphEdge[];
  communities: Community[];
  /** Themes held by at least two artists, most common first. */
  themes: [string, number][];
}

/** Neighbours per artist on genre links. */
const GENRE_NEIGHBOURS = 4;
/** Below this cosine similarity, no genre link. */
const GENRE_MIN_SIMILARITY = 0.3;
/** A genre held by more artists than this doesn't make pairs (too broad to discriminate). */
const GENRE_MAX_POSTING = 600;

/**
 * Artists of the graph: every MBID credited on at least `minListens`
 * listens (each credited artist of a listen counts it), most played
 * first, at most `max`. The name is the credit of a listen where the
 * artist is alone, else the credit as heard.
 */
export function graphArtists(listens: StoredListen[], minListens = 3, max = 3000): GraphArtist[] {
  const rows = new Map<string, { name: string; solo: boolean; listens: number }>();
  for (const l of listens) {
    const solo = l.artistMbids.length === 1;
    for (const mbid of new Set(l.artistMbids)) {
      const row = rows.get(mbid);
      if (row) {
        row.listens++;
        if (solo && !row.solo) {
          row.name = l.artist;
          row.solo = true;
        }
      } else rows.set(mbid, { name: l.artist, solo, listens: 1 });
    }
  }
  return [...rows.entries()]
    .filter(([, r]) => r.listens >= minListens)
    .sort((a, b) => b[1].listens - a[1].listens || a[0].localeCompare(b[0]))
    .slice(0, max)
    .map(([mbid, r]) => ({ mbid, name: r.name, listens: r.listens }));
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
function seeded(seed: number): () => number {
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

export function buildArtistGraph(
  artists: GraphArtist[],
  sources: ReadonlyMap<string, ArtistSource>,
  feats: ReadonlyMap<string, number>,
  builtAt: number,
): ArtistGraph {
  const index = new Map(artists.map((a, i) => [a.mbid, i]));
  // Every genre name seen anywhere: a tag with one of these names is a genre, not a theme.
  const genreNames = new Set<string>();
  for (const s of sources.values()) for (const [g] of s.genres) genreNames.add(norm(g));
  const isTheme = (tag: string) => !genreNames.has(tag) && !/^\d+$/.test(tag) && tag.length <= 40;

  const nodes: GraphNode[] = artists.map((a) => {
    const src = sources.get(a.mbid);
    return {
      id: a.mbid,
      name: src?.name || a.name,
      listens: a.listens,
      genres: topNames(src?.genres ?? [], 3),
      themes: topNames(src?.tags ?? [], 5, isTheme),
      c: 0,
    };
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
    if (!cur || cur[3] < weight) edgeMap.set(key, [x, y, k, weight]);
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
    for (const [other, score] of src.similar) addEdge(i, index.get(other), "similar", score);
  }
  for (const [pair, n] of feats) {
    const [a, b] = pair.split("|");
    addEdge(index.get(a), index.get(b), "collab", Math.min(1, 0.5 + n / 20));
  }
  const edges = [...edgeMap.values()].sort((p, q) => p[0] - q[0] || p[1] - q[1] || p[2] - q[2]);

  // Galaxies: Louvain over every link, weighted.
  const g = new Graph({ type: "undirected", multi: false });
  nodes.forEach((_, i) => g.addNode(String(i)));
  for (const [a, b, , w] of edges) {
    const ka = String(a), kb = String(b);
    if (g.hasEdge(ka, kb)) g.updateEdgeAttribute(ka, kb, "weight", (x: number | undefined) => (x ?? 0) + w);
    else g.addEdge(ka, kb, { weight: w });
  }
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
    let label = "";
    if (key !== "isolated") {
      const score = new Map<string, number>();
      for (const i of members)
        nodes[i].genres.forEach((genre, rank) =>
          score.set(genre, (score.get(genre) ?? 0) + Math.sqrt(nodes[i].listens) / (rank + 1)),
        );
      const top = [...score.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([n]) => n);
      // A name already taken gets its next genres: "rock · indie rock", "rock · punk"…
      label = top[0] ?? "";
      for (let k = 1; label && used.has(label) && k < top.length; k++) label = `${top[0]} · ${top[k]}`;
      if (label) used.add(label);
    }
    return { label, size: members.length, listens };
  });

  const themeCount = new Map<string, number>();
  for (const n of nodes) for (const t of n.themes) themeCount.set(t, (themeCount.get(t) ?? 0) + 1);
  const themes = [...themeCount.entries()]
    .filter(([, n]) => n >= 2)
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));

  return { v: 1, builtAt, nodes, edges, communities, themes };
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
