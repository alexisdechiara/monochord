/**
 * Where each artist sits on the Relations map. Computed once by the
 * background job and stored with the graph, so the page opens on a
 * finished, readable map: no simulation runs in the browser, and the same
 * artist is at the same place on every visit and every device.
 *
 * ForceAtlas2 (LinLog, links inside a galaxy pulling harder than links
 * across) spreads the linked artists; the result is turned so its long
 * side is horizontal, scaled into the layout square and relaxed until no
 * two points overlap (`nodeRadius`). A later layout starts from the
 * previous one (`previous`), so the map the owner knows only shifts as
 * artists come in. Artists linked to nothing stay at 0,0: the page lays
 * them out beside the map.
 *
 * Pure (no `server-only`), unit-tested; only the server imports it.
 */
import Graph from "graphology";
import forceAtlas2 from "graphology-layout-forceatlas2";
import { GRAPH_SPACE, isUnlinked, nodeRadius, type ArtistGraph } from "./artist-graph-types.ts";
import { pairWeights } from "./artist-graph-core.ts";
import { relaxDiscs } from "./disc-relax.ts";

/** Half-side of the area the linked artists may use, around the centre of the square. */
const MAP_EXTENT = 1900;
/** Share of the map's area the points cover, breathing room included. */
const FILL = 0.2;
/** Space kept around a point, as a share of its radius, plus a fixed gap. */
const SPACING = 1.18;
const GAP = 5;
/** Bounds of the biggest point's radius, in layout units. */
const MIN_UNIT = 30;
const MAX_UNIT = 92;
/** Links inside a galaxy pull harder than links across two galaxies. */
const INSIDE = 1.5;
const ACROSS = 0.45;
const COLD_ITERATIONS = 700;
const WARM_ITERATIONS = 160;
/** ForceAtlas2 iterations between two yields to the event loop. */
const CHUNK = 20;
const RELAX_ROUNDS = 260;
/** A previous layout is reused when it knows at least this share of the artists. */
const WARM_SHARE = 0.6;

export type PreviousLayout = {
  /** MBID → position in the previous layout. */
  positions: ReadonlyMap<string, readonly [number, number]>;
  /** Layout units per ForceAtlas2 unit in the previous layout. */
  scale: number;
};

/** FNV-1a, to scatter artists the same way on every run. */
function hash01(text: string, salt: number): number {
  let h = (2166136261 ^ salt) >>> 0;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  // A last scramble: FNV's low bits vary little between near-identical ids.
  h ^= h >>> 15;
  h = Math.imul(h, 0x2c1b3c6d) >>> 0;
  h ^= h >>> 12;
  return (h >>> 0) / 4294967296;
}

export interface Layout {
  /** Run `iterations` more ForceAtlas2 iterations; false once none are left. */
  step(iterations: number): boolean;
  /** Write `x`, `y` and `unit` on the graph, and return the scale to keep for the next layout. */
  finish(): number;
}

export function createLayout(graph: ArtistGraph, previous?: PreviousLayout | null): Layout {
  const nodes = graph.nodes;
  const linked: number[] = [];
  nodes.forEach((n, i) => {
    if (!isUnlinked(graph, n.c)) linked.push(i);
  });
  const top = Math.max(1, ...nodes.map((n) => n.listens));
  const share = (i: number) => nodeRadius(nodes[i].listens, top, 1);

  if (linked.length === 0) {
    return {
      step: () => false,
      finish: () => {
        for (const n of nodes) n.x = n.y = 0;
        graph.unit = MAX_UNIT;
        return 0;
      },
    };
  }

  const g = new Graph({ type: "undirected", multi: false });
  for (const i of linked) g.addNode(String(i));
  const pairs = [...pairWeights(graph.edges).values()];
  for (const { a, b, weight } of pairs)
    g.addEdge(String(a), String(b), { weight: weight * (nodes[a].c === nodes[b].c ? INSIDE : ACROSS) });

  // ── Starting positions ────────────────────────────────────────────
  const known = previous && previous.scale > 0 ? linked.filter((i) => previous.positions.has(nodes[i].id)) : [];
  const warm = !!previous && known.length >= WARM_SHARE * linked.length && known.length >= 3;
  const start = new Map<number, [number, number]>();
  if (warm) {
    const centre = GRAPH_SPACE / 2;
    for (const i of known) {
      const [x, y] = previous!.positions.get(nodes[i].id)!;
      start.set(i, [(x - centre) / previous!.scale, (y - centre) / previous!.scale]);
    }
    // Newcomers start between the neighbours already placed, else in the middle of their galaxy.
    const byGalaxy = new Map<number, [number, number, number]>();
    for (const i of known) {
      const [x, y] = start.get(i)!;
      const sum = byGalaxy.get(nodes[i].c) ?? [0, 0, 0];
      byGalaxy.set(nodes[i].c, [sum[0] + x, sum[1] + y, sum[2] + 1]);
    }
    const around = new Map<number, [number, number, number]>();
    for (const { a, b, weight } of pairs) {
      for (const [from, to] of [[a, b], [b, a]] as const) {
        if (start.has(to) || !start.has(from)) continue;
        const [x, y] = start.get(from)!;
        const sum = around.get(to) ?? [0, 0, 0];
        around.set(to, [sum[0] + x * weight, sum[1] + y * weight, sum[2] + weight]);
      }
    }
    for (const i of linked) {
      if (start.has(i)) continue;
      const sum = around.get(i) ?? byGalaxy.get(nodes[i].c) ?? [0, 0, 1];
      const jitter = 2 + 4 * hash01(nodes[i].id, 3);
      const angle = 2 * Math.PI * hash01(nodes[i].id, 4);
      start.set(i, [sum[0] / sum[2] + jitter * Math.cos(angle), sum[1] / sum[2] + jitter * Math.sin(angle)]);
    }
  } else {
    // Galaxies on a sunflower spiral, the most played in the middle; artists scattered around theirs.
    const golden = Math.PI * (3 - Math.sqrt(5));
    const sizes = new Map<number, number>();
    for (const i of linked) sizes.set(nodes[i].c, (sizes.get(nodes[i].c) ?? 0) + 1);
    const centres = new Map<number, [number, number]>();
    let placed = 0;
    for (const c of [...sizes.keys()].sort((p, q) => p - q)) {
      const r = 26 * Math.sqrt(placed);
      centres.set(c, [r * Math.cos(c * golden), r * Math.sin(c * golden)]);
      placed += sizes.get(c)!;
    }
    for (const i of linked) {
      const [cx, cy] = centres.get(nodes[i].c)!;
      const spread = 6 + 5 * Math.sqrt(sizes.get(nodes[i].c)!);
      const angle = 2 * Math.PI * hash01(nodes[i].id, 1);
      const d = spread * Math.sqrt(hash01(nodes[i].id, 2));
      start.set(i, [cx + d * Math.cos(angle), cy + d * Math.sin(angle)]);
    }
  }
  for (const i of linked) {
    const [x, y] = start.get(i)!;
    g.mergeNodeAttributes(String(i), { x, y });
  }

  const settings = {
    linLogMode: true,
    outboundAttractionDistribution: false,
    adjustSizes: false,
    edgeWeightInfluence: 1,
    scalingRatio: 8,
    strongGravityMode: true,
    gravity: 0.04,
    slowDown: 1 + Math.log(linked.length),
    barnesHutOptimize: linked.length > 600,
    barnesHutTheta: 0.6,
  };
  const newcomers = 1 - known.length / linked.length;
  let left = linked.length < 3 ? 0 : warm ? Math.round(WARM_ITERATIONS + (COLD_ITERATIONS - WARM_ITERATIONS) * newcomers) : COLD_ITERATIONS;

  const step = (iterations: number): boolean => {
    const run = Math.min(left, Math.max(0, Math.floor(iterations)));
    if (run > 0) forceAtlas2.assign(g, { iterations: run, settings, getEdgeWeight: "weight" });
    left -= run;
    return left > 0;
  };

  const finish = (): number => {
    const m = linked.length;
    const xs = new Float64Array(m);
    const ys = new Float64Array(m);
    linked.forEach((i, k) => {
      const at = g.getNodeAttributes(String(i)) as { x: number; y: number };
      xs[k] = Number.isFinite(at.x) ? at.x : 0;
      ys[k] = Number.isFinite(at.y) ? at.y : 0;
    });
    const weights = Float64Array.from(linked, (i) => share(i) ** 2);
    const total = weights.reduce((t, w) => t + w, 0);
    const recentre = () => {
      let mx = 0, my = 0;
      for (let k = 0; k < m; k++) {
        mx += xs[k] * weights[k];
        my += ys[k] * weights[k];
      }
      mx /= total;
      my /= total;
      for (let k = 0; k < m; k++) {
        xs[k] -= mx;
        ys[k] -= my;
      }
    };
    recentre();

    // Stragglers far from everything are pulled in, so they don't shrink the rest.
    const dist = Float64Array.from(xs, (x, k) => Math.hypot(x, ys[k]));
    const sorted = Float64Array.from(dist).sort();
    const far = sorted[Math.min(m - 1, Math.floor(m * 0.97))] || 1;
    for (let k = 0; k < m; k++) {
      if (dist[k] <= far) continue;
      const pulled = far + (dist[k] - far) * 0.3;
      xs[k] *= pulled / dist[k];
      ys[k] *= pulled / dist[k];
    }

    // A fresh layout is turned so its box is as wide as it gets (screens are;
    // the page turns it a quarter on a phone) and its biggest galaxy sits top
    // left: the same data always gives the same map. A warm one keeps the
    // orientation the owner already knows.
    if (!warm && m >= 3) {
      let best = 0, bestRatio = 0;
      for (let turn = 0; turn < 36; turn++) {
        const cos = Math.cos((turn * Math.PI) / 36), sin = Math.sin((turn * Math.PI) / 36);
        let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
        for (let k = 0; k < m; k++) {
          const x = xs[k] * cos - ys[k] * sin, y = xs[k] * sin + ys[k] * cos;
          x0 = Math.min(x0, x);
          x1 = Math.max(x1, x);
          y0 = Math.min(y0, y);
          y1 = Math.max(y1, y);
        }
        const ratio = (x1 - x0) / Math.max(1e-9, y1 - y0);
        if (ratio > bestRatio + 1e-9) {
          bestRatio = ratio;
          best = turn;
        }
      }
      const cos = Math.cos((best * Math.PI) / 36), sin = Math.sin((best * Math.PI) / 36);
      for (let k = 0; k < m; k++) {
        const x = xs[k] * cos - ys[k] * sin;
        ys[k] = xs[k] * sin + ys[k] * cos;
        xs[k] = x;
      }
      const first = nodes[linked[0]].c;
      let fx = 0, fy = 0;
      linked.forEach((i, k) => {
        if (nodes[i].c !== first) return;
        fx += xs[k] * weights[k];
        fy += ys[k] * weights[k];
      });
      const flipX = fx > 0 ? -1 : 1;
      const flipY = fy > 0 ? -1 : 1;
      for (let k = 0; k < m; k++) {
        xs[k] *= flipX;
        ys[k] *= flipY;
      }
    }

    // Scale into the square, then size the points to the room there is.
    const extent = () => {
      let ex = 1e-9, ey = 1e-9;
      for (let k = 0; k < m; k++) {
        ex = Math.max(ex, Math.abs(xs[k]));
        ey = Math.max(ey, Math.abs(ys[k]));
      }
      return [ex, ey] as const;
    };
    let [ex, ey] = extent();
    let scale = Math.min((MAP_EXTENT - MAX_UNIT) / ex, (MAP_EXTENT - MAX_UNIT) / ey);
    for (let k = 0; k < m; k++) {
      xs[k] *= scale;
      ys[k] *= scale;
    }
    let sxx = 0, syy = 0;
    for (let k = 0; k < m; k++) {
      sxx += weights[k] * xs[k] * xs[k];
      syy += weights[k] * ys[k] * ys[k];
    }
    // Area of the ellipse holding most of the points (two standard deviations each way).
    const area = Math.PI * 4 * Math.sqrt(Math.max(1, sxx / total)) * Math.sqrt(Math.max(1, syy / total));
    let need = 0;
    for (const i of linked) need += Math.PI * (share(i) * SPACING) ** 2;
    let unit = Math.min(MAX_UNIT, Math.max(MIN_UNIT, Math.sqrt((FILL * area) / need)));
    const radius = (k: number) => nodeRadius(nodes[linked[k]].listens, top, unit) * SPACING + GAP;

    // Push overlapping points apart, the smaller one giving way more.
    relaxDiscs(
      xs,
      ys,
      Array.from({ length: m }, (_, k) => radius(k)),
      RELAX_ROUNDS,
      (j) => 2 * Math.PI * hash01(nodes[linked[j]].id, 9),
    );

    // The relaxation may have pushed points out: back into the square.
    recentre();
    [ex, ey] = extent();
    const fit = Math.min(1, (MAP_EXTENT - unit) / ex, (MAP_EXTENT - unit) / ey);
    if (fit < 1) {
      for (let k = 0; k < m; k++) {
        xs[k] *= fit;
        ys[k] *= fit;
      }
      unit *= fit;
      scale *= fit;
    }
    // Centre the map's box, not its centre of mass: the page frames the box.
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    for (let k = 0; k < m; k++) {
      minX = Math.min(minX, xs[k]);
      maxX = Math.max(maxX, xs[k]);
      minY = Math.min(minY, ys[k]);
      maxY = Math.max(maxY, ys[k]);
    }
    const ox = GRAPH_SPACE / 2 - (minX + maxX) / 2;
    const oy = GRAPH_SPACE / 2 - (minY + maxY) / 2;
    for (const n of nodes) n.x = n.y = 0;
    linked.forEach((i, k) => {
      nodes[i].x = Math.round((xs[k] + ox) * 10) / 10;
      nodes[i].y = Math.round((ys[k] + oy) * 10) / 10;
    });
    graph.unit = Math.round(unit * 100) / 100;
    return scale;
  };

  return { step, finish };
}

/** Lay the graph out in one go (tests, scripts). Returns the scale to keep for the next layout. */
export function layoutArtistGraph(graph: ArtistGraph, previous?: PreviousLayout | null): number {
  const layout = createLayout(graph, previous);
  while (layout.step(CHUNK)) {
    /* until done */
  }
  return layout.finish();
}

/** The same, giving the event loop a turn between chunks so requests keep being served. */
export async function layoutArtistGraphAsync(graph: ArtistGraph, previous?: PreviousLayout | null): Promise<number> {
  const layout = createLayout(graph, previous);
  while (layout.step(CHUNK)) await new Promise<void>((resolve) => setImmediate(resolve));
  return layout.finish();
}

/** Positions of a laid-out graph, to start the next layout from. */
export function layoutPositions(graph: Pick<ArtistGraph, "nodes" | "communities">): Map<string, readonly [number, number]> {
  const out = new Map<string, readonly [number, number]>();
  for (const n of graph.nodes) if (!isUnlinked(graph, n.c)) out.set(n.id, [n.x, n.y]);
  return out;
}
