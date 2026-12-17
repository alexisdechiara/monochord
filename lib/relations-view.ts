/**
 * Pure helpers of the Relations page's client island
 * (`components/achordion/relations/relations-graph.tsx`): initial
 * positions, point sizes and colours, link colours, neighbours. No
 * WebGL here, so it's unit-tested (`lib/relations-view.test.ts`).
 */
import { ARTIST_PALETTE } from "./artist-color.ts";
import { EDGE_KINDS, type ArtistGraph, type EdgeKind } from "./artist-graph-core.ts";

export const RELATION_PERIODS = ["all", "1y", "30d"] as const;
export type RelationPeriod = (typeof RELATION_PERIODS)[number];

/** Galaxy colours: the artist palette, then a few more hues. */
export const GALAXY_COLORS: readonly string[] = [
  ...ARTIST_PALETTE.map((c) => c.bg),
  "#a3e635",
  "#818cf8",
  "#fb7185",
  "#facc15",
];
/** Colour of artists linked to nothing (the last, label-less community). */
export const UNLINKED_COLOR = "#6b7280";

export const EDGE_COLORS: Record<EdgeKind, string> = {
  genre: "#a5b4fc",
  collab: "#fbbf24",
  member: "#f472b6",
  similar: "#22d3ee",
};
const EDGE_ALPHA: Record<EdgeKind, number> = { genre: 0.16, collab: 0.7, member: 0.7, similar: 0.35 };

/** Space side used by cosmos.gl (its default). */
export const SPACE = 4096;

export function hexToRgba(hex: string, alpha = 1): [number, number, number, number] {
  const m = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex.trim());
  if (!m) return [0.5, 0.5, 0.5, alpha];
  return [parseInt(m[1], 16) / 255, parseInt(m[2], 16) / 255, parseInt(m[3], 16) / 255, alpha];
}

/** Whether community `c` is the unlinked group. */
export function isUnlinked(graph: Pick<ArtistGraph, "communities">, c: number): boolean {
  const com = graph.communities[c];
  return !!com && com.label === "" && c === graph.communities.length - 1;
}

export function galaxyColor(graph: Pick<ArtistGraph, "communities">, c: number): string {
  return isUnlinked(graph, c) ? UNLINKED_COLOR : GALAXY_COLORS[c % GALAXY_COLORS.length];
}

/** Mulberry32, so the layout starts the same way on every visit. */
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

/**
 * Starting positions: galaxies on a sunflower spiral around the centre of
 * the space, the biggest in the middle, each artist scattered around its
 * galaxy's centre. The simulation then pulls linked artists together.
 */
export function initialPositions(graph: Pick<ArtistGraph, "nodes" | "communities">): Float32Array {
  const rng = seeded(7);
  const golden = Math.PI * (3 - Math.sqrt(5));
  const centres = graph.communities.map((com, c) => {
    if (isUnlinked(graph, c)) return [SPACE / 2, SPACE * 0.12] as const; // unlinked: a strip above
    const r = 260 * Math.sqrt(c);
    return [SPACE / 2 + r * Math.cos(c * golden), SPACE / 2 + r * Math.sin(c * golden)] as const;
  });
  const out = new Float32Array(graph.nodes.length * 2);
  graph.nodes.forEach((n, i) => {
    const [cx, cy] = centres[n.c] ?? [SPACE / 2, SPACE / 2];
    const spread = 30 + 9 * Math.sqrt(graph.communities[n.c]?.size ?? 1);
    const a = rng() * Math.PI * 2;
    const d = spread * Math.sqrt(rng());
    out[i * 2] = cx + d * Math.cos(a);
    out[i * 2 + 1] = cy + d * Math.sin(a);
  });
  return out;
}

/** Listens per node for a period (`all` = the whole history). */
export function periodCounts(
  graph: Pick<ArtistGraph, "nodes">,
  periods: Partial<Record<Exclude<RelationPeriod, "all">, number[]>> | null,
  period: RelationPeriod,
): number[] {
  if (period !== "all" && periods?.[period]?.length === graph.nodes.length) return periods[period]!;
  return graph.nodes.map((n) => n.listens);
}

/** Point sizes (pixels): square root of listens, an artist with none stays a dot. */
export function pointSizes(counts: number[], min = 3, max = 26): Float32Array {
  const top = Math.max(1, ...counts);
  return Float32Array.from(counts, (n) => (n > 0 ? min + 2 + (max - min - 2) * Math.sqrt(n / top) : min));
}

/** Flat [x1, y1, …] pairs of node indices, and RGBA per link; hidden kinds are transparent. */
export function linkArrays(
  graph: Pick<ArtistGraph, "edges">,
  shown: ReadonlySet<EdgeKind>,
): { links: Float32Array; colors: Float32Array; widths: Float32Array } {
  const links = new Float32Array(graph.edges.length * 2);
  const colors = new Float32Array(graph.edges.length * 4);
  const widths = new Float32Array(graph.edges.length);
  graph.edges.forEach(([a, b, k, w], i) => {
    const kind = EDGE_KINDS[k] ?? "genre";
    links[i * 2] = a;
    links[i * 2 + 1] = b;
    const [r, g, bl] = hexToRgba(EDGE_COLORS[kind]);
    colors.set([r, g, bl, shown.has(kind) ? EDGE_ALPHA[kind] * (0.5 + w / 2) : 0], i * 4);
    widths[i] = kind === "genre" ? 0.6 + w : 1 + w;
  });
  return { links, colors, widths };
}

export interface Neighbour {
  index: number;
  kinds: EdgeKind[];
  weight: number;
}

/** An artist's linked artists among the kinds shown, strongest first. */
export function neighbours(
  graph: Pick<ArtistGraph, "edges">,
  index: number,
  shown: ReadonlySet<EdgeKind>,
): Neighbour[] {
  const by = new Map<number, Neighbour>();
  for (const [a, b, k, w] of graph.edges) {
    if (a !== index && b !== index) continue;
    const kind = EDGE_KINDS[k];
    if (!kind || !shown.has(kind)) continue;
    const other = a === index ? b : a;
    const n = by.get(other) ?? { index: other, kinds: [], weight: 0 };
    if (!n.kinds.includes(kind)) n.kinds.push(kind);
    // Relations and featurings rank above genre resemblance.
    n.weight = Math.max(n.weight, kind === "genre" ? w : 1 + w);
    by.set(other, n);
  }
  return [...by.values()].sort((x, y) => y.weight - x.weight || x.index - y.index);
}

/** Indices of the links touching `index` among the kinds shown. */
export function linksOf(graph: Pick<ArtistGraph, "edges">, index: number, shown: ReadonlySet<EdgeKind>): number[] {
  const out: number[] = [];
  graph.edges.forEach(([a, b, k], i) => {
    const kind = EDGE_KINDS[k];
    if ((a === index || b === index) && kind && shown.has(kind)) out.push(i);
  });
  return out;
}

/** Accent- and case-folded, for the search box. */
export function fold(s: string): string {
  return s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().trim();
}

/** Artists matching a query: name starts first, then contains; most listened first. */
export function searchNodes(graph: Pick<ArtistGraph, "nodes">, query: string, limit = 8): number[] {
  const q = fold(query);
  if (!q) return [];
  const scored: [number, number][] = [];
  graph.nodes.forEach((n, i) => {
    const name = fold(n.name);
    const at = name.indexOf(q);
    if (at < 0) return;
    const wordStart = at === 0 || /\s|[-'(]/.test(name[at - 1]);
    scored.push([i, (at === 0 ? 2 : wordStart ? 1 : 0) * 1e9 + n.listens]);
  });
  return scored.sort((a, b) => b[1] - a[1]).slice(0, limit).map(([i]) => i);
}
