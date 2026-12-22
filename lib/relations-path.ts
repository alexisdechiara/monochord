/**
 * The way from one artist to another on the Relations map: through whom,
 * and by which links. Pure and client-safe (`lib/relations-path.test.ts`).
 */
import { EDGE_KINDS, type ArtistGraph, type EdgeKind } from "./artist-graph-types.ts";

export interface PathStep {
  /** Kinds of link between the two artists, the firmest first. */
  kinds: EdgeKind[];
  /** Genres both artists have, when a shared genre is one of the links. */
  genres: string[];
}

export interface ArtistPath {
  /** The artists, both ends included. */
  nodes: number[];
  /** `steps[i]` ties `nodes[i]` to `nodes[i + 1]`. */
  steps: PathStep[];
}

/** From a real tie between two artists to a mere likeness: the order links are told in, and preferred. */
const FIRMNESS: readonly EdgeKind[] = ["member", "collab", "session", "similar", "genre"];
/**
 * What going through a link costs. Any one link is cheaper than any two, so
 * a detour never beats a direct link; between ways of the same length, firm
 * links win over shared genres.
 */
const STEP_COST: Record<EdgeKind, number> = { member: 1, collab: 1, session: 1.15, similar: 1.25, genre: 1.6 };
/** A weak link costs this much more than a strong one of the same kind. */
const WEAK_COST = 0.3;

/** The best way from `from` to `to` through the kinds of link shown, or null when there is none. */
export function artistPath(
  graph: Pick<ArtistGraph, "nodes" | "edges">,
  from: number,
  to: number,
  shown: ReadonlySet<EdgeKind>,
): ArtistPath | null {
  const n = graph.nodes.length;
  if (from === to || !graph.nodes[from] || !graph.nodes[to]) return null;
  const next: { to: number; cost: number }[][] = Array.from({ length: n }, () => []);
  for (const [a, b, k, w] of graph.edges) {
    const kind = EDGE_KINDS[k];
    if (!kind || !shown.has(kind)) continue;
    const cost = STEP_COST[kind] + WEAK_COST * (1 - Math.min(1, Math.max(0, w)));
    next[a]?.push({ to: b, cost });
    next[b]?.push({ to: a, cost });
  }

  // Dijkstra; at most 1,500 artists, so a plain scan for the nearest is enough.
  const cost = new Float64Array(n).fill(Infinity);
  const before = new Int32Array(n).fill(-1);
  const done = new Uint8Array(n);
  cost[from] = 0;
  for (;;) {
    let at = -1;
    for (let i = 0; i < n; i++) if (!done[i] && cost[i] < Infinity && (at < 0 || cost[i] < cost[at])) at = i;
    if (at < 0) return null;
    if (at === to) break;
    done[at] = 1;
    for (const step of next[at]) {
      const total = cost[at] + step.cost;
      if (total < cost[step.to]) {
        cost[step.to] = total;
        before[step.to] = at;
      }
    }
  }

  const nodes = [to];
  while (nodes[0] !== from) nodes.unshift(before[nodes[0]]);
  return { nodes, steps: nodes.slice(1).map((b, i) => stepBetween(graph, nodes[i], b, shown)) };
}

function stepBetween(
  graph: Pick<ArtistGraph, "nodes" | "edges">,
  a: number,
  b: number,
  shown: ReadonlySet<EdgeKind>,
): PathStep {
  const kinds = new Set<EdgeKind>();
  for (const [x, y, k] of graph.edges) {
    const kind = EDGE_KINDS[k];
    if (kind && shown.has(kind) && ((x === a && y === b) || (x === b && y === a))) kinds.add(kind);
  }
  const theirs = new Set(graph.nodes[b].genres);
  return {
    kinds: FIRMNESS.filter((kind) => kinds.has(kind)),
    genres: kinds.has("genre") ? graph.nodes[a].genres.filter((g) => theirs.has(g)) : [],
  };
}
