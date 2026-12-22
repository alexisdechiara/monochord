/**
 * Pure helpers of the Relations page's client island
 * (`components/achordion/relations/`): where each artist sits for a
 * period, the camera, point sizes and colours, link styles, picking, label
 * placement, galaxy names. No DOM and no WebGL here, so it is unit-tested
 * (`lib/relations-view.test.ts`).
 */
import { ARTIST_PALETTE } from "./artist-color.ts";
import { contrastRatio, parseColor, toHex } from "./color.ts";
import {
  EDGE_KINDS,
  GRAPH_SPACE,
  isUnlinked,
  nodeRadius,
  type ArtistGraph,
  type EdgeKind,
} from "./artist-graph-types.ts";
import { relaxDiscs } from "./disc-relax.ts";

export const RELATION_PERIODS = ["all", "1y", "30d"] as const;
export type RelationPeriod = (typeof RELATION_PERIODS)[number];

/** What the colour of a point says. */
export const RELATION_LENSES = ["galaxy", "artist", "discovery", "generation"] as const;
export type RelationLens = (typeof RELATION_LENSES)[number];

// ── Colours ───────────────────────────────────────────────────────────

/** The map keeps a night-sky background in both themes. */
export const CANVAS_BACKGROUND = "#0c0c12";

/** Galaxy colours: the artist palette, then a few more hues. Never cycled. */
export const GALAXY_COLORS: readonly string[] = [
  ...ARTIST_PALETTE.map((c) => c.bg),
  "#a3e635",
  "#818cf8",
  "#fb7185",
  "#facc15",
];
/** Galaxies past the palette share one neutral colour: their name tells them apart. */
export const OTHER_GALAXY_COLOR = "#94a3b8";
/** Artists linked to nothing, and values a lens doesn't know. */
export const UNLINKED_COLOR = "#6b7280";

/**
 * Three hues only, checked for colour-blind readers on the dark canvas:
 * collaborations and band membership share one (both say "played
 * together") and differ by their stroke. Genres are context, in grey.
 */
export const EDGE_COLORS: Record<EdgeKind, string> = {
  genre: "#d4d4d4",
  collab: "#d28e05",
  member: "#d28e05",
  similar: "#338ced",
  session: "#e24d8b",
};
/** cosmos.gl link styles: 0 solid, 1 dashed, 2 dotted. */
export const EDGE_STYLES: Record<EdgeKind, 0 | 1 | 2> = { genre: 0, collab: 0, member: 1, similar: 2, session: 0 };
export const EDGE_ALPHA: Record<EdgeKind, number> = { genre: 0.14, collab: 0.85, member: 0.85, similar: 0.42, session: 0.4 };

/** One hue, dark to light, for ordered lenses (older to more recent). */
const RAMP = ["#1757ac", "#2370cd", "#338ced", "#6aabf1", "#9dc8f7", "#cce3fd"];

export function hexToRgba(hex: string, alpha = 1): [number, number, number, number] {
  const m = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex.trim());
  if (!m) return [0.5, 0.5, 0.5, alpha];
  return [parseInt(m[1], 16) / 255, parseInt(m[2], 16) / 255, parseInt(m[3], 16) / 255, alpha];
}

/** Colour at `t` (0 oldest, 1 most recent) on the ordered ramp. */
export function rampColor(t: number): string {
  const at = Math.min(1, Math.max(0, Number.isFinite(t) ? t : 0)) * (RAMP.length - 1);
  const i = Math.min(RAMP.length - 2, Math.floor(at));
  const a = hexToRgba(RAMP[i]);
  const b = hexToRgba(RAMP[i + 1]);
  const mix = (k: number) => Math.round((a[k] + (b[k] - a[k]) * (at - i)) * 255);
  return `#${[mix(0), mix(1), mix(2)].map((v) => v.toString(16).padStart(2, "0")).join("")}`;
}

/** Contrast a point needs against the canvas to be seen (WCAG's floor for graphics). */
const MIN_POINT_CONTRAST = 3;

/**
 * A colour chosen for a light page (an artist's own colour), lightened
 * step by step until it stands out on the dark canvas.
 */
export function onCanvas(hex: string): string {
  const canvas = parseColor(CANVAS_BACKGROUND);
  let color = parseColor(hex);
  if (!canvas || !color) return UNLINKED_COLOR;
  for (let i = 0; i < 16 && contrastRatio(color, canvas) < MIN_POINT_CONTRAST; i++) {
    color = { r: color.r + (1 - color.r) * 0.12, g: color.g + (1 - color.g) * 0.12, b: color.b + (1 - color.b) * 0.12, a: 1 };
  }
  return toHex(color);
}

export function galaxyColor(graph: Pick<ArtistGraph, "communities">, c: number): string {
  if (isUnlinked(graph, c)) return UNLINKED_COLOR;
  return GALAXY_COLORS[c] ?? OTHER_GALAXY_COLOR;
}

/** Decades before this one share its step: one composer born in 1685 must not stretch the ramp. */
const FIRST_DECADE = 1940;
/** The "generation" lens needs this share of artists with a known start year. */
const GENERATION_MIN_SHARE = 0.3;

export function yearOf(unixSeconds: number): number {
  return new Date(unixSeconds * 1000).getUTCFullYear();
}

function decadeOf(year: number): number {
  return Math.max(FIRST_DECADE, Math.floor(year / 10) * 10);
}

/** Whether a lens has enough data to be offered. */
export function lensAvailable(graph: Pick<ArtistGraph, "nodes">, lens: RelationLens): boolean {
  if (lens !== "generation") return true;
  if (graph.nodes.length === 0) return false;
  return graph.nodes.filter((n) => n.begin !== undefined).length / graph.nodes.length >= GENERATION_MIN_SHARE;
}

export interface LensColors {
  /** One hex per node. */
  colors: string[];
  /** Ordered lenses only: the values on the ramp (years or decades), oldest first. */
  legend: { value: number; color: string }[];
  /** Whether some artists have no value for this lens (drawn grey). */
  unknown: boolean;
}

/** Colour of every point for a lens. `artistHex` gives an artist's own colour. */
export function lensColors(
  graph: Pick<ArtistGraph, "nodes" | "communities">,
  lens: RelationLens,
  artistHex: (node: { id: string; name: string }) => string,
): LensColors {
  if (lens === "galaxy") return { colors: graph.nodes.map((n) => galaxyColor(graph, n.c)), legend: [], unknown: false };
  if (lens === "artist") return { colors: graph.nodes.map((n) => artistHex(n)), legend: [], unknown: false };
  const values = graph.nodes.map((n) =>
    lens === "discovery" ? (n.first > 0 ? yearOf(n.first) : null) : n.begin !== undefined ? decadeOf(n.begin) : null,
  );
  const known = values.filter((v): v is number => v !== null);
  const step = lens === "discovery" ? 1 : 10;
  const min = Math.min(...known);
  const max = Math.max(...known);
  const span = Math.max(1, (max - min) / step);
  const color = (v: number) => rampColor((v - min) / step / span);
  const legend: LensColors["legend"] = [];
  if (known.length) for (let v = min; v <= max; v += step) legend.push({ value: v, color: color(v) });
  return {
    colors: values.map((v) => (v === null ? UNLINKED_COLOR : color(v))),
    legend,
    unknown: known.length < values.length,
  };
}

// ── Periods and sizes ─────────────────────────────────────────────────

/** Listens per node for a period (`all` = the whole history). */
export function periodCounts(
  graph: Pick<ArtistGraph, "nodes">,
  periods: Partial<Record<Exclude<RelationPeriod, "all">, number[]>> | null,
  period: RelationPeriod,
): number[] {
  if (period !== "all" && periods?.[period]?.length === graph.nodes.length) return periods[period]!;
  return graph.nodes.map((n) => n.listens);
}

/** Smallest point, in pixels across, when the whole map is in view. */
export const MIN_POINT_PX = 5;

/** A point's diameter in pixels when the whole map is in view (`kFit` pixels per unit); 0 for an absent one. */
export function pointPx(radius: number, kFit: number): number {
  if (radius <= 0) return 0;
  return Math.max(MIN_POINT_PX, 2 * radius * kFit);
}

/**
 * How points grow with the zoom (`ratio` = zoom / zoom that shows the whole
 * map): like the map when zooming out, so they never overlap, and slower
 * than the map when zooming in, so room opens up for names.
 */
export function zoomScale(ratio: number): number {
  return ratio <= 1 ? Math.max(0, ratio) : Math.pow(ratio, 0.45);
}

// ── Where each artist sits ────────────────────────────────────────────

export interface Box {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

export interface Arrangement {
  /** [x0, y0, x1, y1, …] in layout units, y down. */
  positions: Float32Array;
  /** Radius of each point, layout units. */
  radii: Float32Array;
  /** Box of the linked artists. */
  map: Box;
  /** Box of the artists linked to nothing, when there are some. */
  loose: Box | null;
  /** Box of everything. */
  all: Box;
}

const GOLDEN_ANGLE = Math.PI * (3 - Math.sqrt(5));
/** Room around each unlinked artist, and how much of their disc is filled. */
const LOOSE_PAD = 1.25;
const LOOSE_FILL = 0.6;
/** Gap between the map and the unlinked artists, in biggest-point radii. */
const LOOSE_MARGIN = 2.5;
/** Breathing room kept around each point when a period resizes them. */
const RELAX_PAD = 1.04;
const RELAX_GAP = 1.5;
const RELAX_ROUNDS = 120;

function emptyBox(): Box {
  return { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };
}

function grow(box: Box, x: number, y: number, r: number): void {
  box.minX = Math.min(box.minX, x - r);
  box.minY = Math.min(box.minY, y - r);
  box.maxX = Math.max(box.maxX, x + r);
  box.maxY = Math.max(box.maxY, y + r);
}

function union(a: Box, b: Box | null): Box {
  if (!b) return { ...a };
  return {
    minX: Math.min(a.minX, b.minX),
    minY: Math.min(a.minY, b.minY),
    maxX: Math.max(a.maxX, b.maxX),
    maxY: Math.max(a.maxY, b.maxY),
  };
}

/**
 * Positions and sizes for a period. Linked artists keep the place the
 * server gave them (mirrored on a tall screen, so the map's long side runs
 * down it); the ones linked to nothing gather in a disc beside the map,
 * most played in the middle. Sizes follow the period's listens, and points
 * a period made bigger push their neighbours just enough not to overlap.
 */
export function arrange(
  graph: Pick<ArtistGraph, "nodes" | "communities" | "unit">,
  counts: readonly number[],
  portrait: boolean,
): Arrangement {
  const n = graph.nodes.length;
  const unit = graph.unit > 0 ? graph.unit : 60;
  const top = Math.max(1, ...counts);
  const radii = new Float32Array(n);
  const xs = new Float64Array(n);
  const ys = new Float64Array(n);
  const loose: number[] = [];
  const map = emptyBox();
  graph.nodes.forEach((node, i) => {
    radii[i] = nodeRadius(counts[i] ?? 0, top, unit);
    if (isUnlinked(graph, node.c)) {
      loose.push(i);
      return;
    }
    xs[i] = portrait ? node.y : node.x;
    ys[i] = portrait ? node.x : node.y;
    grow(map, xs[i], ys[i], radii[i]);
  });
  if (loose.length === n) grow(map, GRAPH_SPACE / 2, GRAPH_SPACE / 2, 0);

  if (loose.length) {
    loose.sort((a, b) => (counts[b] ?? 0) - (counts[a] ?? 0) || a - b);
    const areas = loose.map((i) => (Math.PI * (radii[i] * LOOSE_PAD) ** 2) / LOOSE_FILL);
    const total = Math.sqrt(areas.reduce((s, a) => s + a, 0) / Math.PI);
    const alone = loose.length === n;
    const cx = alone || portrait ? (map.minX + map.maxX) / 2 : map.maxX + LOOSE_MARGIN * unit + total;
    const cy = alone || !portrait ? (map.minY + map.maxY) / 2 : map.maxY + LOOSE_MARGIN * unit + total;
    let before = 0;
    loose.forEach((i, k) => {
      const d = k === 0 ? 0 : Math.sqrt((before + areas[k] / 2) / Math.PI);
      xs[i] = cx + d * Math.cos(k * GOLDEN_ANGLE);
      ys[i] = cy + d * Math.sin(k * GOLDEN_ANGLE);
      before += areas[k];
    });
  }

  relaxDiscs(xs, ys, Float64Array.from(radii, (r) => r * RELAX_PAD + RELAX_GAP), RELAX_ROUNDS, (j) => j * GOLDEN_ANGLE);

  const positions = new Float32Array(n * 2);
  const linkedBox = emptyBox();
  const looseBox = emptyBox();
  graph.nodes.forEach((node, i) => {
    positions[i * 2] = xs[i];
    positions[i * 2 + 1] = ys[i];
    grow(isUnlinked(graph, node.c) ? looseBox : linkedBox, xs[i], ys[i], radii[i]);
  });
  const mapBox = loose.length === n ? map : linkedBox;
  const looseOrNull = loose.length ? looseBox : null;
  const all = !loose.length ? mapBox : loose.length === n ? looseBox : union(mapBox, looseOrNull);
  return { positions, radii, map: mapBox, loose: looseOrNull, all };
}

/**
 * The same places with the sizes of a moment of the replay: artists grow
 * where they will end up, so nothing moves and nothing overlaps. Those not
 * heard yet have no size.
 */
export function replayArrangement(
  graph: Pick<ArtistGraph, "unit">,
  final: Arrangement,
  counts: readonly number[],
  top: number,
): Arrangement {
  const unit = graph.unit > 0 ? graph.unit : 60;
  return { ...final, radii: Float32Array.from(counts, (n) => (n > 0 ? nodeRadius(n, top, unit) : 0)) };
}

/** Box of each galaxy's points (null for an empty one), by community index. */
export function galaxyBoxes(
  graph: Pick<ArtistGraph, "nodes" | "communities">,
  arrangement: Pick<Arrangement, "positions" | "radii">,
): (Box | null)[] {
  const boxes = graph.communities.map(() => emptyBox());
  graph.nodes.forEach((n, i) => {
    const box = boxes[n.c];
    if (box) grow(box, arrangement.positions[i * 2], arrangement.positions[i * 2 + 1], arrangement.radii[i]);
  });
  return boxes.map((b) => (Number.isFinite(b.minX) ? b : null));
}

/** Box of a few points (a way between two artists), or null for none. */
export function pointsBox(arrangement: Pick<Arrangement, "positions" | "radii">, points: readonly number[]): Box | null {
  if (points.length === 0) return null;
  const box = emptyBox();
  for (const i of points) grow(box, arrangement.positions[i * 2], arrangement.positions[i * 2 + 1], arrangement.radii[i]);
  return box;
}

// ── Camera ────────────────────────────────────────────────────────────

/** The layout point at the centre of the canvas, and pixels per layout unit. */
export interface Camera {
  x: number;
  y: number;
  k: number;
}

/** Pixels kept free around what the camera frames. */
export interface Padding {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

/** Canvas width, in pixels, under which the map's buttons sit in a row on top instead of down its right side. */
export const COMPACT_WIDTH = 560;

/** Room around the whole map: for the buttons, the galaxy names over it and the hint under it. */
export function framePadding(width: number): Padding {
  return width < COMPACT_WIDTH
    ? { left: 16, right: 16, top: 72, bottom: 46 }
    : { left: 30, right: 66, top: 34, bottom: 42 };
}

/** The camera that shows the whole of `box`. */
export function fitCamera(box: Box, width: number, height: number, pad: Padding = framePadding(width)): Camera {
  const bw = Math.max(1, box.maxX - box.minX);
  const bh = Math.max(1, box.maxY - box.minY);
  const w = Math.max(1, width - pad.left - pad.right);
  const h = Math.max(1, height - pad.top - pad.bottom);
  const k = Math.min(w / bw, h / bh);
  // The box's centre lands in the middle of the padded area, not of the canvas.
  return {
    x: (box.minX + box.maxX) / 2 - (pad.left - pad.right) / 2 / k,
    y: (box.minY + box.maxY) / 2 - (pad.top - pad.bottom) / 2 / k,
    k,
  };
}

export function toScreen(cam: Camera, width: number, height: number, x: number, y: number): [number, number] {
  return [width / 2 + (x - cam.x) * cam.k, height / 2 + (y - cam.y) * cam.k];
}

export function toWorld(cam: Camera, width: number, height: number, sx: number, sy: number): [number, number] {
  return [cam.x + (sx - width / 2) / cam.k, cam.y + (sy - height / 2) / cam.k];
}

/** Zooms to `k`, keeping the layout point under the screen point (sx, sy) where it is. */
export function zoomAround(cam: Camera, width: number, height: number, sx: number, sy: number, k: number): Camera {
  const [wx, wy] = toWorld(cam, width, height, sx, sy);
  return { x: wx - (sx - width / 2) / k, y: wy - (sy - height / 2) / k, k };
}

/** Keeps the zoom within bounds and the centre of the screen over the content. */
export function clampCamera(cam: Camera, box: Box, minK: number, maxK: number): Camera {
  return {
    x: Math.min(box.maxX, Math.max(box.minX, cam.x)),
    y: Math.min(box.maxY, Math.max(box.minY, cam.y)),
    k: Math.min(maxK, Math.max(minK, cam.k)),
  };
}

/**
 * The same camera as a cosmos.gl view transform (d3-zoom convention, space
 * y up, origin at the centre of the space), for positions sent through
 * `cosmosPositions`.
 */
export function cosmosTransform(cam: Camera, width: number, height: number): { k: number; x: number; y: number } {
  const half = GRAPH_SPACE / 2;
  return {
    k: cam.k,
    x: (width / 2) * (1 - cam.k) + cam.k * (half - cam.x),
    y: (height / 2) * (1 - cam.k) + cam.k * (half - cam.y),
  };
}

/** Positions as cosmos.gl wants them: same x, y pointing up. */
export function cosmosPositions(positions: Float32Array): Float32Array {
  const out = new Float32Array(positions.length);
  for (let i = 0; i < positions.length; i += 2) {
    out[i] = positions[i];
    out[i + 1] = GRAPH_SPACE - positions[i + 1];
  }
  return out;
}

// ── Picking ───────────────────────────────────────────────────────────

export interface PickIndex {
  cell: number;
  cells: Map<number, number[]>;
  positions: Float32Array;
}

const cellKey = (cx: number, cy: number) => (cx + 32768) * 65536 + (cy + 32768);

/** A grid over the points, to find the one under the pointer without scanning them all. */
export function buildPickIndex(positions: Float32Array, cell: number): PickIndex {
  const size = Math.max(1, cell);
  const cells = new Map<number, number[]>();
  for (let i = 0; i < positions.length / 2; i++) {
    const key = cellKey(Math.floor(positions[i * 2] / size), Math.floor(positions[i * 2 + 1] / size));
    const list = cells.get(key);
    if (list) list.push(i);
    else cells.set(key, [i]);
  }
  return { cell: size, cells, positions };
}

/**
 * The point under (x, y), or -1. `radiusOf` is each point's radius as
 * drawn, `slop` the extra reach around it (a finger needs more than a
 * cursor), both in layout units; `reach` bounds the search.
 */
export function pickPoint(
  index: PickIndex,
  x: number,
  y: number,
  reach: number,
  radiusOf: (i: number) => number,
  slop: number,
): number {
  const span = Math.max(1, Math.ceil(reach / index.cell));
  const cx = Math.floor(x / index.cell);
  const cy = Math.floor(y / index.cell);
  let best = -1;
  let bestGap = Infinity;
  for (let dx = -span; dx <= span; dx++)
    for (let dy = -span; dy <= span; dy++) {
      const list = index.cells.get(cellKey(cx + dx, cy + dy));
      if (!list) continue;
      for (const i of list) {
        const gap = Math.hypot(index.positions[i * 2] - x, index.positions[i * 2 + 1] - y) - radiusOf(i);
        if (gap <= slop && gap < bestGap) {
          bestGap = gap;
          best = i;
        }
      }
    }
  return best;
}

// ── Names over the map ────────────────────────────────────────────────

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface PlacedLabel extends Rect {
  index: number;
  /** Side of the point: 0 under, 1 right, 2 above, 3 left, then the corners (see `labelRect`). */
  anchor: number;
}

const LABEL_CELL = 64;
const LABEL_GAP = 3;
const LABEL_ANCHORS = [0, 1, 2, 3, 4, 5, 6, 7] as const;
/** Points a name may hide at most when it has no free spot (see `mayCover`). */
const MAX_COVERED = 3;

function labelRect(anchor: number, cx: number, cy: number, r: number, w: number, h: number): Rect {
  if (anchor === 0) return { x: cx - w / 2, y: cy + r + LABEL_GAP, w, h };
  if (anchor === 1) return { x: cx + r + LABEL_GAP + 1, y: cy - h / 2, w, h };
  if (anchor === 2) return { x: cx - w / 2, y: cy - r - LABEL_GAP - h, w, h };
  if (anchor === 3) return { x: cx - r - LABEL_GAP - 1 - w, y: cy - h / 2, w, h };
  // Corners: under right, under left, above right, above left.
  const d = r * Math.SQRT1_2 + 1;
  const right = anchor === 4 || anchor === 6;
  const under = anchor === 4 || anchor === 5;
  return { x: right ? cx + d : cx - d - w, y: under ? cy + d : cy - d - h, w, h };
}

/** What is already on the map, in a grid: the points, and the names placed so far. */
function occupancy(count: number, at: (i: number) => readonly [number, number], radius: (i: number) => number) {
  const rects = new Map<number, Rect[]>();
  const discs = new Map<number, number[]>();
  const each = (x0: number, y0: number, x1: number, y1: number, visit: (key: number) => boolean | void): boolean => {
    for (let cx = Math.floor(x0 / LABEL_CELL); cx <= Math.floor(x1 / LABEL_CELL); cx++)
      for (let cy = Math.floor(y0 / LABEL_CELL); cy <= Math.floor(y1 / LABEL_CELL); cy++)
        if (visit(cellKey(cx, cy))) return true;
    return false;
  };
  for (let i = 0; i < count; i++) {
    const r = radius(i);
    if (r < 1.5) continue;
    const [x, y] = at(i);
    each(x - r, y - r, x + r, y + r, (key) => {
      const list = discs.get(key);
      if (list) list.push(i);
      else discs.set(key, [i]);
    });
  }
  return {
    add(rect: Rect): void {
      each(rect.x, rect.y, rect.x + rect.w, rect.y + rect.h, (key) => {
        const list = rects.get(key);
        if (list) list.push(rect);
        else rects.set(key, [rect]);
      });
    },
    /** Whether a name is there already. */
    taken(rect: Rect): boolean {
      return each(rect.x - LABEL_GAP, rect.y - LABEL_GAP, rect.x + rect.w + LABEL_GAP, rect.y + rect.h + LABEL_GAP, (key) =>
        (rects.get(key) ?? []).some(
          (o) =>
            rect.x < o.x + o.w + LABEL_GAP &&
            o.x < rect.x + rect.w + LABEL_GAP &&
            rect.y < o.y + o.h + 1 &&
            o.y < rect.y + rect.h + 1,
        ),
      );
    },
    /** The points under a rectangle, `self` aside. */
    covered(rect: Rect, self = -1): number[] {
      const out = new Set<number>();
      each(rect.x - LABEL_GAP, rect.y - LABEL_GAP, rect.x + rect.w + LABEL_GAP, rect.y + rect.h + LABEL_GAP, (key) => {
        for (const j of discs.get(key) ?? []) {
          if (j === self || out.has(j)) continue;
          const [px, py] = at(j);
          const dx = Math.max(rect.x - px, 0, px - rect.x - rect.w);
          const dy = Math.max(rect.y - py, 0, py - rect.y - rect.h);
          const r = radius(j) + 1;
          if (dx * dx + dy * dy < r * r) out.add(j);
        }
      });
      return [...out];
    },
  };
}

/** Whether two rectangles overlap or nearly touch. */
export function rectsMeet(a: Rect, b: Rect): boolean {
  return (
    a.x < b.x + b.w + LABEL_GAP && b.x < a.x + a.w + LABEL_GAP && a.y < b.y + b.h + LABEL_GAP && b.y < a.y + a.h + LABEL_GAP
  );
}

/**
 * Which names fit, and where: the most important first, each under its
 * point when there is room, else beside, above or at a corner of it, never
 * over another name. A name covers no point either, unless `mayCover`
 * allows it (a much smaller point, or a dimmed one) and no spot is free.
 * Coordinates are pixels at the current zoom, with no pan: dragging the
 * map then moves the names without reshuffling them.
 */
export function placeLabels(opts: {
  /** Candidates, most important first. */
  order: readonly number[];
  /** Number of points; all of them are obstacles. */
  count: number;
  at: (i: number) => readonly [number, number];
  radius: (i: number) => number;
  width: (i: number) => number;
  height: number;
  /** Rectangles already taken (galaxy names). */
  fixed?: readonly Rect[];
  /** Whether the name of `i` may hide the point `j` when it has no free spot. */
  mayCover?: (i: number, j: number) => boolean;
  /** Where each name was last time: tried first, so names don't jump about. */
  previous?: ReadonlyMap<number, number>;
  limit?: number;
  /** Most points a name may hide where `mayCover` allows it. */
  maxCovered?: number;
}): PlacedLabel[] {
  const map = occupancy(opts.count, opts.at, opts.radius);
  for (const r of opts.fixed ?? []) map.add(r);
  const placed: PlacedLabel[] = [];
  const limit = opts.limit ?? Infinity;
  const seen = new Set<number>();
  for (const i of opts.order) {
    if (placed.length >= limit) break;
    if (seen.has(i) || i < 0 || i >= opts.count) continue;
    seen.add(i);
    const [cx, cy] = opts.at(i);
    const r = opts.radius(i);
    const w = opts.width(i);
    const first = opts.previous?.get(i);
    const anchors = first === undefined ? LABEL_ANCHORS : [first, ...LABEL_ANCHORS.filter((a) => a !== first)];
    let best: PlacedLabel | null = null;
    let hidden = (opts.maxCovered ?? MAX_COVERED) + 1;
    for (const anchor of anchors) {
      const rect = labelRect(anchor, cx, cy, r, w, opts.height);
      if (map.taken(rect)) continue;
      const under = map.covered(rect, i);
      if (under.length < hidden && (under.length === 0 || (opts.mayCover && under.every((j) => opts.mayCover!(i, j))))) {
        best = { ...rect, index: i, anchor };
        hidden = under.length;
        if (hidden === 0) break;
      }
    }
    if (!best) continue;
    map.add(best);
    placed.push(best);
  }
  return placed;
}

export interface PlacedCaption extends Rect {
  /** The galaxy. */
  c: number;
  /** Which of the places tried it got, to try it first next time. */
  spot: number;
}

/** Places tried along a galaxy's upper and lower edges, and per side of the grid inside it. */
const EDGE_SPOTS = 9;
const INNER_SPOTS = 5;
/** Beyond this, a galaxy's name hides too much: it is left out until the zoom opens some room. */
const MAX_CAPTION_COST = 5;

/**
 * Where each galaxy's name goes: against the galaxy's upper edge if
 * possible, else its lower edge or an emptier place inside it, wherever it
 * hides the fewest points and no other galaxy's name.
 */
export function placeCaptions(opts: {
  /** Most important first. */
  captions: readonly { c: number; w: number; members: readonly number[] }[];
  height: number;
  /** Number of points; all of them count as hidden when covered. */
  count: number;
  at: (i: number) => readonly [number, number];
  radius: (i: number) => number;
  /** Rectangles already taken (the map's buttons). */
  fixed?: readonly Rect[];
  /** The part of the map in view: a name outside it would be cut. */
  frame?: Box | null;
  previous?: ReadonlyMap<number, number>;
}): PlacedCaption[] {
  const map = occupancy(opts.count, opts.at, opts.radius);
  for (const r of opts.fixed ?? []) map.add(r);
  const out: PlacedCaption[] = [];
  const h = opts.height;
  for (const { c, w, members } of opts.captions) {
    if (members.length === 0) continue;
    const discs = members.map((i) => [...opts.at(i), opts.radius(i)] as const);
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity, sumX = 0, sumR = 0;
    for (const [x, y, r] of discs) {
      minX = Math.min(minX, x - r);
      maxX = Math.max(maxX, x + r);
      minY = Math.min(minY, y - r);
      maxY = Math.max(maxY, y + r);
      sumX += x * r * r;
      sumR += r * r;
    }
    const [bw, bh] = [maxX - minX, maxY - minY];
    const middle = sumR > 0 ? sumX / sumR : (minX + maxX) / 2;

    let best: PlacedCaption | null = null;
    let bestCost = MAX_CAPTION_COST;
    const consider = (spot: number, cx: number, y: number, bias: number) => {
      const rect = { x: cx - w / 2, y, w, h };
      let cost = bias + (0.9 * Math.abs(cx - middle)) / Math.max(w, bw);
      if (opts.previous?.get(c) === spot) cost -= 0.8;
      const f = opts.frame;
      if (f && (rect.x < f.minX || rect.x + w > f.maxX || y < f.minY || y + h > f.maxY)) cost += 6;
      if (cost >= bestCost || map.taken(rect)) return;
      for (const j of map.covered(rect)) cost += 0.6 + 0.6 * (opts.radius(j) / 5) ** 2;
      if (cost >= bestCost) return;
      bestCost = cost;
      best = { ...rect, c, spot };
    };
    for (let s = 0; s < EDGE_SPOTS; s++) {
      const cx = minX + ((s + 0.5) / EDGE_SPOTS) * bw;
      let top = Infinity, bottom = -Infinity;
      for (const [x, y, r] of discs) {
        if (Math.abs(x - cx) > w / 2 + r + LABEL_GAP) continue;
        top = Math.min(top, y - r);
        bottom = Math.max(bottom, y + r);
      }
      if (top === Infinity) continue;
      consider(s, cx, top - LABEL_GAP * 2 - h, 0.6 * ((top - minY) / Math.max(1, bh)));
      consider(EDGE_SPOTS + s, cx, bottom + LABEL_GAP * 2, 0.8 + 0.6 * ((maxY - bottom) / Math.max(1, bh)));
    }
    for (let a = 0; a < INNER_SPOTS; a++)
      for (let b = 0; b < INNER_SPOTS; b++) {
        const cx = minX + ((a + 0.5) / INNER_SPOTS) * bw;
        const cy = minY + ((b + 0.5) / INNER_SPOTS) * bh;
        consider(2 * EDGE_SPOTS + a * INNER_SPOTS + b, cx, cy - h / 2, 1.6);
      }
    if (!best) continue;
    map.add(best);
    out.push(best);
  }
  return out;
}

/** Pixels of map per name in the overview. */
const AREA_PER_NAME = 13_000;

/**
 * How many artists may show their name at this zoom (`ratio` = zoom / zoom
 * that shows the whole map): the same density of names at every zoom, so
 * the most played are named first and the others as the map opens up.
 */
export function nameBudget(width: number, height: number, ratio: number): number {
  return Math.round(Math.max(8, (width * height) / AREA_PER_NAME) * Math.max(1, ratio * ratio));
}

/** Links fade in as the map opens up: over the whole map they are a backdrop, not the subject. */
export function linkFade(ratio: number): number {
  return 0.5 + 0.5 * Math.min(1, Math.max(0, (ratio - 1) / 2));
}

/** Artists to name, most listened of the period first; `only` restricts them (a galaxy, a theme). */
export function labelOrder(counts: readonly number[], limit: number, only?: readonly number[] | null): number[] {
  const pool = only ?? counts.map((_, i) => i);
  return pool
    .filter((i) => (counts[i] ?? 0) > 0)
    .sort((a, b) => counts[b] - counts[a] || a - b)
    .slice(0, limit);
}

// ── Galaxies ──────────────────────────────────────────────────────────

/** How to name a galaxy: by its genres, else after its most played artist. */
export type GalaxyName =
  | { kind: "genre"; label: string }
  | { kind: "around"; name: string }
  | { kind: "unlinked" }
  | { kind: "unnamed" };

export function galaxyName(graph: Pick<ArtistGraph, "nodes" | "communities">, c: number): GalaxyName {
  const com = graph.communities[c];
  if (!com) return { kind: "unnamed" };
  if (isUnlinked(graph, c)) return { kind: "unlinked" };
  if (com.label) return { kind: "genre", label: com.label };
  const lead = graph.nodes[com.lead[0]];
  return lead ? { kind: "around", name: lead.name } : { kind: "unnamed" };
}

/** A galaxy's name in the reader's language. `t` reads the `Relations` messages. */
export function galaxyLabel(
  t: (key: "galaxies.around" | "galaxies.unnamed" | "unlinked", values?: Record<string, string>) => string,
  graph: Pick<ArtistGraph, "nodes" | "communities">,
  c: number,
): string {
  const name = galaxyName(graph, c);
  if (name.kind === "genre") return name.label;
  if (name.kind === "around") return t("galaxies.around", { name: name.name });
  return name.kind === "unlinked" ? t("unlinked") : t("galaxies.unnamed");
}

/** Galaxies this small get no name on the map. */
const MIN_CAPTIONED = 3;

/** The galaxies named on the map, most played first, with their name as a title. */
export function galaxyTitles(
  graph: Pick<ArtistGraph, "nodes" | "communities">,
  counts: readonly number[],
  names: readonly string[],
  locale: string,
): { c: number; text: string }[] {
  return galaxyRows(graph, counts)
    .filter((row) => row.size >= MIN_CAPTIONED && row.listens > 0 && names[row.index])
    .map((row) => {
      const name = names[row.index];
      return { c: row.index, text: name.charAt(0).toLocaleUpperCase(locale) + name.slice(1) };
    });
}

export interface GalaxyRow {
  index: number;
  size: number;
  /** Listens of the period. */
  listens: number;
  /** Share of the period's listens, 0-1. */
  share: number;
}

/** Galaxies for the side panel: the period's biggest first, the unlinked group last. */
export function galaxyRows(graph: Pick<ArtistGraph, "nodes" | "communities">, counts: readonly number[]): GalaxyRow[] {
  const listens = graph.communities.map(() => 0);
  let total = 0;
  graph.nodes.forEach((n, i) => {
    if (listens[n.c] === undefined) return;
    listens[n.c] += counts[i] ?? 0;
    total += counts[i] ?? 0;
  });
  return graph.communities
    .map((com, index) => ({ index, size: com.size, listens: listens[index], share: total > 0 ? listens[index] / total : 0 }))
    .filter((row) => row.size > 0)
    .sort(
      (a, b) =>
        Number(isUnlinked(graph, a.index)) - Number(isUnlinked(graph, b.index)) || b.listens - a.listens || a.index - b.index,
    );
}

/** A galaxy's artists, the period's most played first. */
export function galaxyMembers(graph: Pick<ArtistGraph, "nodes">, counts: readonly number[], c: number): number[] {
  const out: number[] = [];
  graph.nodes.forEach((n, i) => {
    if (n.c === c) out.push(i);
  });
  return out.sort((a, b) => (counts[b] ?? 0) - (counts[a] ?? 0) || a - b);
}

/**
 * Artists who tie galaxies together: linked (by more than a shared genre)
 * to artists of other galaxies. Those reaching the most galaxies first.
 */
export function bridges(
  graph: Pick<ArtistGraph, "nodes" | "edges" | "communities">,
  limit = 5,
): { index: number; galaxies: number[] }[] {
  const reach = new Map<number, Map<number, number>>();
  const note = (from: number, to: number, w: number) => {
    const a = graph.nodes[from];
    const b = graph.nodes[to];
    if (!a || !b || a.c === b.c || isUnlinked(graph, a.c) || isUnlinked(graph, b.c)) return;
    const seen = reach.get(from) ?? new Map<number, number>();
    seen.set(b.c, (seen.get(b.c) ?? 0) + w);
    reach.set(from, seen);
  };
  for (const [a, b, k, w] of graph.edges) {
    if (EDGE_KINDS[k] === "genre") continue;
    note(a, b, w);
    note(b, a, w);
  }
  const weight = (m: Map<number, number>) => [...m.values()].reduce((s, w) => s + w, 0);
  return [...reach.entries()]
    .sort(
      (x, y) =>
        y[1].size - x[1].size ||
        weight(y[1]) - weight(x[1]) ||
        graph.nodes[y[0]].listens - graph.nodes[x[0]].listens ||
        x[0] - y[0],
    )
    .slice(0, limit)
    .map(([index, seen]) => ({ index, galaxies: [...seen.keys()].sort((a, b) => a - b) }));
}

// ── Links ─────────────────────────────────────────────────────────────

/** Per-link arrays for cosmos.gl; hidden kinds stay in place, transparent, so indices hold. */
export function linkArrays(
  graph: Pick<ArtistGraph, "edges">,
  shown: ReadonlySet<EdgeKind>,
  /** Whether an artist is on the map; links to an absent one are hidden. */
  present: (i: number) => boolean = () => true,
): { links: Float32Array; colors: Float32Array; widths: Float32Array; styles: Float32Array } {
  const links = new Float32Array(graph.edges.length * 2);
  const colors = new Float32Array(graph.edges.length * 4);
  const widths = new Float32Array(graph.edges.length);
  const styles = new Float32Array(graph.edges.length);
  graph.edges.forEach(([a, b, k, w], i) => {
    const kind = EDGE_KINDS[k] ?? "genre";
    links[i * 2] = a;
    links[i * 2 + 1] = b;
    const [r, g, bl] = hexToRgba(EDGE_COLORS[kind]);
    colors.set([r, g, bl, shown.has(kind) && present(a) && present(b) ? EDGE_ALPHA[kind] * (0.55 + 0.45 * w) : 0], i * 4);
    widths[i] = kind === "genre" ? 0.5 + 0.5 * w : 1 + w;
    styles[i] = EDGE_STYLES[kind];
  });
  return { links, colors, widths, styles };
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
    // Anything firmer than a shared genre ranks above it.
    n.weight = Math.max(n.weight, kind === "genre" ? w : 1 + w);
    by.set(other, n);
  }
  for (const n of by.values()) n.kinds.sort((x, y) => EDGE_KINDS.indexOf(x) - EDGE_KINDS.indexOf(y));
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

/** Indices of the shown links whose two ends are both in `members`. */
export function linksWithin(
  graph: Pick<ArtistGraph, "edges">,
  members: ReadonlySet<number>,
  shown: ReadonlySet<EdgeKind>,
): number[] {
  const out: number[] = [];
  graph.edges.forEach(([a, b, k], i) => {
    const kind = EDGE_KINDS[k];
    if (kind && shown.has(kind) && members.has(a) && members.has(b)) out.push(i);
  });
  return out;
}

// ── Search ────────────────────────────────────────────────────────────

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
