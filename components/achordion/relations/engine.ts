import type { Graph as CosmosGraph } from "@cosmos.gl/graph";
import type { ArtistGraph, EdgeKind } from "@/lib/artist-graph-types";
import {
  CANVAS_BACKGROUND,
  COMPACT_WIDTH,
  EDGE_COLORS,
  EDGE_STYLES,
  buildPickIndex,
  clampCamera,
  cosmosPositions,
  cosmosTransform,
  fitCamera,
  hexToRgba,
  labelOrder,
  linkArrays,
  linkFade,
  linksOf,
  linksWithin,
  nameBudget,
  neighbours,
  pickPoint,
  placeCaptions,
  rectsMeet,
  placeLabels,
  pointPx,
  toScreen,
  toWorld,
  zoomAround,
  zoomScale,
  type Arrangement,
  type Box,
  type Camera,
  type PickIndex,
  type PlacedLabel,
  type Rect,
} from "@/lib/relations-view";

/**
 * Draws the Relations map and handles its gestures, outside React: cosmos.gl
 * renders the points and links (no simulation, positions come from the
 * server), a 2D canvas above it draws names and rings and receives every
 * pointer event. The camera, picking and label placement are the pure
 * helpers of `lib/relations-view.ts`.
 */

export interface EngineScene {
  graph: ArtistGraph;
  /** Listens of the period, per node. */
  counts: readonly number[];
  arrangement: Arrangement;
  /** One hex per node. */
  colors: readonly string[];
  /** Galaxy names to write above the galaxies, most important first. */
  captions: readonly { c: number; text: string; color: string }[];
  /** While the history is replayed: artists not heard yet are absent, those first heard this month are ringed. */
  replay?: { fresh: readonly number[]; glide: number } | null;
}

export interface Emphasis {
  selected: number | null;
  /** The galaxy or theme put forward, as node indices. */
  members: readonly number[] | null;
  /** A search match to point at. */
  ring: number | null;
  /** The way between two artists: `kinds[i]` is the link drawn from `nodes[i]` to `nodes[i + 1]`. */
  path: { nodes: readonly number[]; kinds: readonly EdgeKind[] } | null;
}

export interface EngineHandlers {
  onSelect(index: number | null): void;
  /** The visitor tried a gesture that is left to the page: say how to do it. */
  onHint(kind: "wheel" | "touch"): void;
  /** What the hover card says about an artist. */
  describe(index: number): { title: string; detail: string };
  onResize(width: number, height: number): void;
}

const MOVE_MS = 450;
const FADE_MS = 140;
/** Names drawn at most, and candidates looked at. */
const MAX_LABELS = 170;
const LABEL_CANDIDATES = 420;
/** A name may hide a point this much smaller than its own, when it has no free spot. */
const COVER_RATIO = 0.62;
const LABEL_HEIGHT = 15;
/** Dot, then the galaxy's name. */
const CAPTION_INDENT = 14;
/** Room the ring of a chosen point takes around it. */
const RING_ROOM = 5;
const LABEL_CHARS = 24;
/** Newcomers of a replayed month that get a ring, and that are named before the others. */
const FRESH_RINGS = 24;
const FRESH_NAMES = 6;
/** The way between two artists is drawn over the map, this thick. */
const PATH_WIDTH = 3;
/** Same strokes as the links under it: solid, dashed, dotted. */
const PATH_DASHES = [[], [9, 6], [2, 6]] as const;
/** How far in and out the zoom goes, relative to the zoom showing everything. */
const MIN_ZOOM = 0.7;
const MAX_ZOOM = 14;
/** Extra reach around a point, px: a finger needs more than a cursor. */
const SLOP_MOUSE = 4;
const SLOP_TOUCH = 14;

const ease = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);

interface Pointer {
  x: number;
  y: number;
  startX: number;
  startY: number;
  at: number;
  type: string;
  moved: boolean;
}

export class RelationsEngine {
  private cosmos: CosmosGraph | null = null;
  private ctx: CanvasRenderingContext2D | null = null;
  private width = 0;
  private height = 0;
  private scene: EngineScene | null = null;
  private shown: ReadonlySet<EdgeKind> = new Set();
  private emphasis: Emphasis = { selected: null, members: null, ring: null, path: null };
  private cam: Camera = { x: 2048, y: 2048, k: 1 };
  private fit: Camera = { x: 2048, y: 2048, k: 1 };
  private anim: { from: Camera; to: Camera; start: number } | null = null;
  /** The visitor moved the camera: a resize then keeps their view instead of reframing. */
  private moved = false;
  /** Gestures are the map's alone (full screen); otherwise the page keeps the wheel and one finger. */
  private free = false;
  private px = new Float32Array(0);
  private pick: PickIndex | null = null;
  private galaxies: number[][] = [];
  private hover: number | null = null;
  /** The hovered point once the pointer has rested on it: what the highlight follows. */
  private settled: number | null = null;
  private hoverTimer: ReturnType<typeof setTimeout> | undefined;
  private focusSet: number[] = [];
  private labels = new Map<number, { rect: PlacedLabel; alpha: number; on: boolean }>();
  private captionRects: { rect: Rect; text: string; color: string }[] = [];
  private captionSpots = new Map<number, number>();
  private labelsDirty = true;
  private labelZoom = -1;
  private widths = new Map<string, number>();
  private fontFamily = "sans-serif";
  private frame = 0;
  private last = 0;
  private dirty = true;
  /** cosmos.gl is animating a change until then: keep drawing. */
  private glideUntil = 0;
  /** Points are on the move until then: names and rings wait for them to land. */
  private busyUntil = 0;
  private wasBusy = false;
  /** How much the zoom scales the points, and the value cosmos.gl was last given. */
  private sizeScale = 1;
  private appliedScale = -1;
  private appliedLinks = -1;
  private widest = 0;
  private pointers = new Map<number, Pointer>();
  private pinch: { distance: number; x: number; y: number } | null = null;
  private pointer: { x: number; y: number } | null = null;
  private observer: ResizeObserver | null = null;
  private destroyed = false;
  private readonly reduced: boolean;

  constructor(
    private readonly host: HTMLDivElement,
    private readonly overlay: HTMLCanvasElement,
    private readonly card: HTMLElement,
    private readonly handlers: EngineHandlers,
  ) {
    this.reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  }

  /** Creates the WebGL graph. Resolves to false when the browser can't draw it. */
  async start(): Promise<boolean> {
    try {
      if (!document.createElement("canvas").getContext("webgl2")) return false;
    } catch {
      return false;
    }
    const { Graph } = await import("@cosmos.gl/graph");
    if (this.destroyed) return false;
    const graph = new Graph(this.host, {
      backgroundColor: CANVAS_BACKGROUND,
      enableSimulation: false,
      enableRenderLoop: false,
      rescalePositions: false,
      fitViewOnInit: false,
      enableZoom: false,
      enableDrag: false,
      enableRightClickRepulsion: false,
      renderHoveredPointRing: false,
      scalePointsOnZoom: false,
      pointDefaultSize: 4,
      pointGreyoutOpacity: 0.2,
      linkGreyoutOpacity: 0.05,
      curvedLinks: true,
      linkDefaultWidth: 1,
      linkDashLength: 6,
      linkDashGap: 4,
      linkVisibilityDistanceRange: [90, 560],
      linkVisibilityMinTransparency: 0.35,
      transitionDuration: this.reduced ? 0 : MOVE_MS,
      pixelRatio: Math.min(2, window.devicePixelRatio || 1),
      attribution: "",
    });
    await graph.ready;
    if (this.destroyed) {
      graph.destroy();
      return false;
    }
    this.cosmos = graph;
    this.ctx = this.overlay.getContext("2d");
    this.fontFamily = getComputedStyle(this.overlay).fontFamily || "sans-serif";
    // Names were measured with the fallback font if the real one arrives late.
    void document.fonts?.ready.then(() => {
      this.widths.clear();
      this.labelsDirty = true;
      this.dirty = true;
    });
    this.measure();
    this.observer = new ResizeObserver(() => this.measure());
    this.observer.observe(this.host);
    this.listen();
    this.frame = requestAnimationFrame(this.tick);
    return true;
  }

  destroy(): void {
    this.destroyed = true;
    cancelAnimationFrame(this.frame);
    clearTimeout(this.hoverTimer);
    this.observer?.disconnect();
    this.unlisten();
    this.cosmos?.destroy();
    this.cosmos = null;
  }

  // ── What to draw ─────────────────────────────────────────────────────

  /** New positions, sizes or colours. Changes glide unless `snap`. */
  setScene(scene: EngineScene, snap = false): void {
    const g = this.cosmos;
    if (!g) return;
    const first = !this.scene;
    const moved = !first && this.scene!.arrangement.positions !== scene.arrangement.positions;
    const relink = first || !!scene.replay || !!this.scene!.replay;
    this.scene = scene;
    const { positions } = scene.arrangement;
    this.galaxies = scene.graph.communities.map(() => []);
    scene.graph.nodes.forEach((n, i) => this.galaxies[n.c]?.push(i));
    this.pick = buildPickIndex(positions, 2 * Math.max(1, scene.graph.unit));
    // Same places (another colouring, the next month of the replay): the camera is left alone.
    if (first || moved) {
      const fit = fitCamera(scene.arrangement.all, this.width, this.height);
      const kept = { ...this.cam, k: (this.cam.k * fit.k) / this.fit.k };
      this.fit = fit;
      this.anim = null;
      this.setCam(first || !this.moved ? { ...fit } : this.bounded(kept));
    }
    g.setPointPositions(cosmosPositions(positions), true);
    this.applySizes();
    const colors = new Float32Array(scene.colors.length * 4);
    scene.colors.forEach((hex, i) => colors.set(hexToRgba(hex, (scene.counts[i] ?? 0) > 0 ? 1 : scene.replay ? 0 : 0.3), i * 4));
    g.setPointColors(colors);
    if (relink) this.applyLinks();
    const glide = first || snap || this.reduced ? 0 : Math.min(MOVE_MS, scene.replay?.glide ?? MOVE_MS);
    g.render(undefined, glide);
    if (glide) this.glideUntil = performance.now() + glide + 60;
    if (glide && moved) this.busyUntil = this.glideUntil;
    if (relink) this.applyHighlight();
    this.labelsDirty = true;
    this.dirty = true;
  }

  setShown(shown: ReadonlySet<EdgeKind>): void {
    this.shown = shown;
    if (!this.scene || !this.cosmos) return;
    this.applyLinks();
    this.cosmos.render(undefined, 0);
    this.applyHighlight();
  }

  setEmphasis(emphasis: Emphasis): void {
    this.emphasis = emphasis;
    this.applyHighlight();
  }

  /** In full screen the map takes every gesture; otherwise the wheel and one finger scroll the page. */
  setFree(free: boolean): void {
    this.free = free;
    this.overlay.style.touchAction = free ? "none" : "pan-y";
  }

  // ── Camera moves ─────────────────────────────────────────────────────

  focusNode(index: number, snap = false): void {
    const s = this.scene;
    if (!s || index < 0 || index >= s.graph.nodes.length) return;
    const p = s.arrangement.positions;
    this.moveTo({ x: p[index * 2], y: p[index * 2 + 1], k: Math.max(this.cam.k, this.fit.k * 2.6) }, snap);
  }

  /** Frames a set of points (a galaxy, a way between two artists). */
  showBox(box: Box, snap = false): void {
    // Names stick out of the box: a narrow map leaves them room too.
    const side = this.width < COMPACT_WIDTH ? 64 : 80;
    const cam = fitCamera(box, this.width, this.height, { left: side, right: side, top: 76, bottom: 76 });
    this.moveTo({ ...cam, k: Math.min(cam.k, this.fit.k * 6) }, snap);
  }

  zoomBy(factor: number): void {
    this.moveTo(zoomAround(this.cam, this.width, this.height, this.width / 2, this.height / 2, this.cam.k * factor));
  }

  reset(): void {
    this.moved = false;
    this.moveTo(this.fit, false, false);
  }

  private setCam(cam: Camera): void {
    this.cam = cam;
    this.sizeScale = zoomScale(cam.k / this.fit.k);
    this.dirty = true;
  }

  private bounded(cam: Camera): Camera {
    const box = this.scene?.arrangement.all;
    return box ? clampCamera(cam, box, this.fit.k * MIN_ZOOM, this.fit.k * MAX_ZOOM) : cam;
  }

  private moveTo(target: Camera, snap = false, byVisitor = true): void {
    const to = this.bounded(target);
    if (byVisitor) this.moved = true;
    if (snap || this.reduced) {
      this.anim = null;
      this.setCam(to);
    } else this.anim = { from: { ...this.cam }, to, start: performance.now() };
    this.dirty = true;
  }

  // ── Sizes, links, highlight ──────────────────────────────────────────

  private measure(): void {
    const rect = this.host.getBoundingClientRect();
    const width = Math.round(rect.width);
    const height = Math.round(rect.height);
    if (!width || !height || (width === this.width && height === this.height)) return;
    this.width = width;
    this.height = height;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    this.overlay.width = Math.round(width * dpr);
    this.overlay.height = Math.round(height * dpr);
    this.ctx?.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.handlers.onResize(width, height);
    const s = this.scene;
    if (s && this.cosmos) {
      const fit = fitCamera(s.arrangement.all, width, height);
      const kept = { ...this.cam, k: (this.cam.k * fit.k) / this.fit.k };
      this.fit = fit;
      this.anim = null;
      this.setCam(this.moved ? this.bounded(kept) : { ...fit });
      this.applySizes();
      this.cosmos.render(undefined, 0);
    }
    this.labelsDirty = true;
    this.dirty = true;
  }

  /** Diameters in pixels when everything is in view; the zoom then scales them all at once. */
  private applySizes(): void {
    const s = this.scene;
    if (!s || !this.cosmos) return;
    this.px = Float32Array.from(s.arrangement.radii, (r) => pointPx(r, this.fit.k));
    this.widest = this.px.reduce((m, v) => Math.max(m, v), 0);
    this.cosmos.setPointSizes(this.px);
  }

  private applyLinks(): void {
    const s = this.scene;
    if (!s || !this.cosmos) return;
    const { links, colors, widths, styles } = linkArrays(s.graph, this.shown, s.replay ? (i) => this.present(i) : undefined);
    this.cosmos.setLinks(links);
    this.cosmos.setLinkColors(colors);
    this.cosmos.setLinkWidths(widths);
    this.cosmos.setLinkStyles(styles);
  }

  /** Whether an artist is on the map: while replaying, only those heard so far are. */
  private present(i: number): boolean {
    return !this.scene?.replay || (this.scene.counts[i] ?? 0) > 0;
  }

  /** The artist being looked at: under the pointer, else selected (a way between two artists shows whole). */
  private focus(): number | null {
    return this.settled ?? (this.emphasis.path ? null : this.emphasis.selected);
  }

  /** The points put forward together: a way between two artists, a galaxy, a theme. */
  private group(): readonly number[] | null {
    return this.emphasis.path?.nodes ?? this.emphasis.members;
  }

  private applyHighlight(): void {
    const s = this.scene;
    const g = this.cosmos;
    if (!s || !g) return;
    const focus = this.focus();
    if (focus !== null && focus < s.graph.nodes.length) {
      this.focusSet = [focus, ...neighbours(s.graph, focus, this.shown).map((n) => n.index)].filter((i) => this.present(i));
      g.setConfigPartial({
        highlightedPointIndices: this.focusSet,
        highlightedLinkIndices: linksOf(s.graph, focus, this.shown),
      });
    } else if (this.emphasis.path) {
      // Its links are drawn over the map (`paintPath`).
      this.focusSet = [];
      g.setConfigPartial({ highlightedPointIndices: [...this.emphasis.path.nodes], highlightedLinkIndices: [] });
    } else if (this.emphasis.members) {
      this.focusSet = [];
      g.setConfigPartial({
        highlightedPointIndices: [...this.emphasis.members],
        highlightedLinkIndices: linksWithin(s.graph, new Set(this.emphasis.members), this.shown),
      });
    } else {
      this.focusSet = [];
      g.setConfigPartial({ highlightedPointIndices: undefined, highlightedLinkIndices: undefined });
    }
    this.labelsDirty = true;
    this.dirty = true;
  }

  // ── Frame ────────────────────────────────────────────────────────────

  private tick = (now: number): void => {
    this.frame = requestAnimationFrame(this.tick);
    const g = this.cosmos;
    if (!g || !this.scene || !this.width) return;
    const dt = Math.min(64, now - (this.last || now));
    this.last = now;
    let draw = this.dirty;
    this.dirty = false;
    if (this.anim) {
      const t = Math.min(1, (now - this.anim.start) / MOVE_MS);
      const e = ease(t);
      const { from, to } = this.anim;
      // The zoom glides in ratio, so it feels even from far to near.
      this.setCam({ x: from.x + (to.x - from.x) * e, y: from.y + (to.y - from.y) * e, k: from.k * Math.pow(to.k / from.k, e) });
      if (t >= 1) this.anim = null;
      draw = true;
    }
    if (now < this.glideUntil) draw = true;
    const busy = now < this.busyUntil;
    if (busy || this.wasBusy) {
      draw = true;
      if (!busy) this.labelsDirty = true;
    }
    this.wasBusy = busy;
    if (this.cam.k !== this.labelZoom || this.labelsDirty) {
      this.layoutLabels(busy);
      draw = true;
    }
    if (this.fade(dt)) draw = true;
    if (!draw) return;
    // What is asked for shows its links in full; the whole map keeps them in the background.
    const links = this.focusSet.length || this.group() ? 1 : linkFade(this.cam.k / this.fit.k);
    if (this.sizeScale !== this.appliedScale || links !== this.appliedLinks) {
      this.appliedScale = this.sizeScale;
      this.appliedLinks = links;
      g.setConfigPartial({ pointSizeScale: this.sizeScale, linkOpacity: links });
    }
    g.setViewTransform(cosmosTransform(this.cam, this.width, this.height), [this.width, this.height]);
    g.renderOneFrame();
    this.paint(busy);
  };

  /** Radius of point `i` as drawn, px. */
  private radius(i: number): number {
    return ((this.px[i] ?? 0) * this.sizeScale) / 2;
  }

  private textWidth(text: string, font: string): number {
    const key = `${font}|${text}`;
    let w = this.widths.get(key);
    if (w === undefined && this.ctx) {
      this.ctx.font = font;
      w = this.ctx.measureText(text).width;
      this.widths.set(key, w);
    }
    return w ?? text.length * 6;
  }

  private font(weight: number, size = 12): string {
    return `${weight} ${size}px ${this.fontFamily}`;
  }

  private nameOf(i: number): string {
    const name = this.scene?.graph.nodes[i]?.name ?? "";
    return name.length > LABEL_CHARS ? `${name.slice(0, LABEL_CHARS - 1).trimEnd()}…` : name;
  }

  /** Decides which names show at this zoom (pan-independent, see `placeLabels`). */
  private layoutLabels(busy: boolean): void {
    const s = this.scene;
    if (!s) return;
    this.labelsDirty = false;
    this.labelZoom = this.cam.k;
    const k = this.cam.k;
    const ratio = k / this.fit.k;
    const pos = s.arrangement.positions;
    const count = s.graph.nodes.length;
    const at = (i: number) => [pos[i * 2] * k, pos[i * 2 + 1] * k] as const;
    const radius = (i: number) => this.radius(i);
    const focus = this.focus();
    const members = this.group();
    const path = this.emphasis.path;
    const asked = focus !== null || members !== null;

    // Galaxy names. Over the whole map they stay inside the canvas, clear of the buttons.
    const whole = ratio < 1.05;
    const left = this.fit.x * k - this.width / 2;
    const top = this.fit.y * k - this.height / 2;
    const compact = this.width < COMPACT_WIDTH;
    const buttons = compact
      ? { x: left + this.width - 214, y: top, w: 214, h: 60 }
      : { x: left + this.width - 60, y: top, w: 60, h: 214 };
    const captions = placeCaptions({
      captions: s.captions.map((cap) => ({
        c: cap.c,
        w: CAPTION_INDENT + this.textWidth(cap.text, this.font(600)),
        members: this.galaxies[cap.c] ?? [],
      })),
      height: LABEL_HEIGHT,
      count,
      at,
      radius,
      fixed: whole ? [buttons] : [],
      frame: whole ? { minX: left + 6, minY: top + 6, maxX: left + this.width - 6, maxY: top + this.height - 26 } : null,
      previous: this.captionSpots,
    });
    this.captionSpots = new Map(captions.map((c) => [c.c, c.spot]));
    const texts = new Map(s.captions.map((cap) => [cap.c, cap]));
    this.captionRects = captions.map((rect) => ({ rect, text: texts.get(rect.c)!.text, color: texts.get(rect.c)!.color }));

    let order: number[] = [];
    if (!busy) {
      if (focus !== null) order = this.focusSet;
      else if (path) order = [path.nodes[0], path.nodes[path.nodes.length - 1], ...path.nodes];
      else order = labelOrder(s.counts, Math.min(LABEL_CANDIDATES, nameBudget(this.width, this.height, ratio)), members);
      const first = [this.emphasis.selected, this.emphasis.ring].filter((i): i is number => i !== null);
      if (s.replay && !asked) first.push(...s.replay.fresh.slice(0, FRESH_NAMES));
      if (first.length) order = [...first, ...order].filter((i) => this.present(i));
    }
    // Dimmed points may be hidden by a name; the others only by a much bigger point's.
    const lit = focus !== null ? new Set(this.focusSet) : members !== null ? new Set(members) : null;
    const previous = new Map<number, number>();
    for (const [i, l] of this.labels) if (l.on) previous.set(i, l.rect.anchor);
    const placed = placeLabels({
      order,
      count,
      at,
      // A name keeps clear of the ring drawn around its point.
      radius: (i) => radius(i) + (this.ringed(i, focus) ? RING_ROOM : 0),
      width: (i) => this.textWidth(this.nameOf(i), this.font(i === focus ? 600 : 500)),
      height: LABEL_HEIGHT,
      fixed: asked ? [] : captions,
      mayCover: (i, j) => (lit !== null && !lit.has(j)) || radius(j) < COVER_RATIO * radius(i),
      previous,
      limit: MAX_LABELS,
      // Everyone on the way between two artists is named, whatever dimmed points that hides.
      maxCovered: path && focus === null ? Infinity : undefined,
    });
    // Once something is asked for, artists' names win over galaxies'.
    if (asked) this.captionRects = this.captionRects.filter(({ rect }) => !placed.some((name) => rectsMeet(rect, name)));
    for (const l of this.labels.values()) l.on = false;
    for (const rect of placed) {
      const cur = this.labels.get(rect.index);
      if (cur) {
        cur.rect = rect;
        cur.on = true;
      } else this.labels.set(rect.index, { rect, alpha: this.reduced ? 1 : 0, on: true });
    }
  }

  /** Whether a ring is drawn around a point, for its name to keep clear of it. */
  private ringed(i: number, focus: number | null): boolean {
    const { selected, ring, path } = this.emphasis;
    if (i === focus || i === selected || i === ring) return true;
    return path ? i === path.nodes[path.nodes.length - 1] : (this.scene?.replay?.fresh.slice(0, FRESH_RINGS).includes(i) ?? false);
  }

  /** The way between two artists: a stroke per link, in the colour and dashes of its kind, from edge to edge. */
  private paintPath(ctx: CanvasRenderingContext2D, s: EngineScene, path: NonNullable<Emphasis["path"]>): void {
    const pos = s.arrangement.positions;
    ctx.lineCap = "round";
    path.kinds.forEach((kind, step) => {
      const [a, b] = [path.nodes[step], path.nodes[step + 1]];
      const [ax, ay] = toScreen(this.cam, this.width, this.height, pos[a * 2], pos[a * 2 + 1]);
      const [bx, by] = toScreen(this.cam, this.width, this.height, pos[b * 2], pos[b * 2 + 1]);
      const length = Math.hypot(bx - ax, by - ay);
      const [ra, rb] = [this.radius(a) + RING_ROOM, this.radius(b) + RING_ROOM];
      if (length <= ra + rb) return;
      const [ux, uy] = [(bx - ax) / length, (by - ay) / length];
      ctx.beginPath();
      ctx.moveTo(ax + ux * ra, ay + uy * ra);
      ctx.lineTo(bx - ux * rb, by - uy * rb);
      ctx.setLineDash([]);
      ctx.lineWidth = PATH_WIDTH + 4;
      ctx.strokeStyle = CANVAS_BACKGROUND;
      ctx.stroke();
      ctx.setLineDash([...PATH_DASHES[EDGE_STYLES[kind]]]);
      ctx.lineWidth = PATH_WIDTH;
      ctx.strokeStyle = EDGE_COLORS[kind];
      ctx.stroke();
    });
    ctx.setLineDash([]);
    ctx.lineCap = "butt";
  }

  /** Names fade in and out. Returns whether some are still fading. */
  private fade(dt: number): boolean {
    let fading = false;
    const step = this.reduced ? 1 : dt / FADE_MS;
    for (const [i, l] of this.labels) {
      const target = l.on ? 1 : 0;
      if (l.alpha === target) {
        if (!l.on) this.labels.delete(i);
        continue;
      }
      l.alpha = l.on ? Math.min(1, l.alpha + step) : Math.max(0, l.alpha - step);
      fading = true;
    }
    return fading;
  }

  private paint(busy: boolean): void {
    const ctx = this.ctx;
    const s = this.scene;
    if (!ctx || !s) return;
    const { width, height, cam } = this;
    ctx.clearRect(0, 0, width, height);
    const ox = width / 2 - cam.x * cam.k;
    const oy = height / 2 - cam.y * cam.k;
    const focus = this.focus();
    const asked = focus !== null || this.group() !== null;
    const path = focus === null && !busy ? this.emphasis.path : null;
    if (path) this.paintPath(ctx, s, path);
    ctx.textBaseline = "top";
    ctx.textAlign = "left";
    ctx.lineJoin = "round";

    // Galaxy names: a dot in the galaxy's colour, the name in the text ink.
    ctx.font = this.font(600);
    for (const { rect, text, color } of this.captionRects) {
      const x = Math.round(rect.x + ox);
      const y = Math.round(rect.y + oy);
      if (x > width || y > height || x + rect.w < 0 || y + rect.h < 0) continue;
      ctx.globalAlpha = asked ? 0.35 : 0.9;
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.arc(x + 4, y + LABEL_HEIGHT / 2, 4, 0, Math.PI * 2);
      ctx.fill();
      ctx.lineWidth = 3;
      ctx.strokeStyle = CANVAS_BACKGROUND;
      ctx.strokeText(text, x + CAPTION_INDENT, y + 2);
      ctx.fillStyle = "#ffffff";
      ctx.fillText(text, x + CAPTION_INDENT, y + 2);
    }

    for (const [i, l] of this.labels) {
      const x = Math.round(l.rect.x + ox);
      const y = Math.round(l.rect.y + oy);
      if (x > width || y > height || x + l.rect.w < 0 || y + l.rect.h < 0) continue;
      const strong = i === focus || i === this.emphasis.selected || path?.nodes.includes(i) || this.radius(i) >= 11;
      ctx.font = this.font(i === focus ? 600 : 500);
      ctx.globalAlpha = l.alpha * 0.9;
      ctx.lineWidth = 3;
      ctx.strokeStyle = CANVAS_BACKGROUND;
      ctx.strokeText(this.nameOf(i), x, y + 1);
      ctx.globalAlpha = l.alpha * (strong ? 0.96 : 0.74);
      ctx.fillStyle = "#ffffff";
      ctx.fillText(this.nameOf(i), x, y + 1);
    }
    ctx.globalAlpha = 1;

    // Rings: the search match, the selection, the point under the pointer.
    if (!busy) {
      const ring = (i: number | null, lineWidth: number, alpha: number, dash: number[]) => {
        if (i === null || i >= s.graph.nodes.length || !this.present(i)) return;
        const [x, y] = toScreen(cam, width, height, s.arrangement.positions[i * 2], s.arrangement.positions[i * 2 + 1]);
        ctx.beginPath();
        ctx.arc(x, y, this.radius(i) + 3.5, 0, Math.PI * 2);
        ctx.setLineDash(dash);
        ctx.lineWidth = lineWidth;
        ctx.strokeStyle = `rgba(255,255,255,${alpha})`;
        ctx.stroke();
      };
      if (!asked) for (const i of s.replay?.fresh.slice(0, FRESH_RINGS) ?? []) ring(i, 1.5, 0.85, []);
      if (this.emphasis.path) ring(this.emphasis.path.nodes[this.emphasis.path.nodes.length - 1], 2, 1, []);
      if (this.emphasis.ring !== this.emphasis.selected) ring(this.emphasis.ring, 1.5, 0.9, [4, 3]);
      ring(this.emphasis.selected, 2, 1, []);
      if (this.hover !== this.emphasis.selected) ring(this.hover, 1.5, 0.75, []);
      ctx.setLineDash([]);
    }
    this.placeCard();
  }

  /** The hover card follows its point: above it, or under when there is no room. */
  private placeCard(): void {
    const s = this.scene;
    const i = this.hover;
    if (!s || i === null || this.pointers.size > 0) {
      this.card.style.visibility = "hidden";
      return;
    }
    const [x, y] = toScreen(this.cam, this.width, this.height, s.arrangement.positions[i * 2], s.arrangement.positions[i * 2 + 1]);
    const r = this.radius(i);
    const w = this.card.offsetWidth;
    const h = this.card.offsetHeight;
    const left = Math.min(this.width - w - 6, Math.max(6, x - w / 2));
    const above = y - r - 10 - h;
    const top = above >= 6 ? above : Math.min(this.height - h - 6, y + r + 24);
    this.card.style.transform = `translate(${Math.round(left)}px, ${Math.round(top)}px)`;
    this.card.style.visibility = "visible";
  }

  // ── Pointer, wheel, keys ─────────────────────────────────────────────

  private at(e: { clientX: number; clientY: number }): [number, number] {
    const rect = this.overlay.getBoundingClientRect();
    return [e.clientX - rect.left, e.clientY - rect.top];
  }

  private pickAt(x: number, y: number, touch: boolean): number {
    const s = this.scene;
    if (!s || !this.pick) return -1;
    const k = this.cam.k;
    const [wx, wy] = toWorld(this.cam, this.width, this.height, x, y);
    const slop = (touch ? SLOP_TOUCH : SLOP_MOUSE) / k;
    const reach = (this.widest * this.sizeScale) / 2 / k + slop;
    return pickPoint(this.pick, wx, wy, reach, (i) => (this.present(i) ? this.radius(i) / k : -Infinity), slop);
  }

  private setHover(index: number | null): void {
    if (index === this.hover) return;
    this.hover = index;
    this.overlay.style.cursor = index === null ? "grab" : "pointer";
    if (index !== null) {
      const { title, detail } = this.handlers.describe(index);
      const [a, b] = [this.card.querySelector("[data-title]"), this.card.querySelector("[data-detail]")];
      if (a) a.textContent = title;
      if (b) b.textContent = detail;
    }
    // The highlight waits for the pointer to rest, and lingers a moment when it leaves.
    clearTimeout(this.hoverTimer);
    this.hoverTimer = setTimeout(
      () => {
        if (this.settled === this.hover) return;
        this.settled = this.hover;
        this.applyHighlight();
      },
      index === null ? 90 : 110,
    );
    this.dirty = true;
  }

  private onDown = (e: PointerEvent): void => {
    const [x, y] = this.at(e);
    this.pointers.set(e.pointerId, { x, y, startX: x, startY: y, at: performance.now(), type: e.pointerType, moved: false });
    if (e.pointerType !== "touch") {
      this.overlay.setPointerCapture(e.pointerId);
      this.overlay.style.cursor = "grabbing";
    }
    this.pinch = null;
    this.anim = null;
    this.setHover(null);
  };

  private onMove = (e: PointerEvent): void => {
    const [x, y] = this.at(e);
    const p = this.pointers.get(e.pointerId);
    if (!p) {
      if (e.pointerType !== "touch") {
        const hit = this.pickAt(x, y, false);
        this.setHover(hit >= 0 ? hit : null);
      }
      return;
    }
    const dx = x - p.x;
    const dy = y - p.y;
    p.x = x;
    p.y = y;
    const touch = p.type === "touch";
    if (!p.moved && Math.hypot(x - p.startX, y - p.startY) > (touch ? 10 : 4)) {
      p.moved = true;
      // One finger scrolls the page: tell the visitor the map wants two.
      if (touch && !this.free && this.pointers.size === 1) this.handlers.onHint("touch");
    }
    if (this.pointers.size === 2) {
      const [a, b] = [...this.pointers.values()];
      const distance = Math.hypot(a.x - b.x, a.y - b.y);
      const mx = (a.x + b.x) / 2;
      const my = (a.y + b.y) / 2;
      if (this.pinch && this.pinch.distance > 0) {
        const moved = { ...this.cam, x: this.cam.x - (mx - this.pinch.x) / this.cam.k, y: this.cam.y - (my - this.pinch.y) / this.cam.k };
        this.setCam(this.bounded(zoomAround(moved, this.width, this.height, mx, my, moved.k * (distance / this.pinch.distance))));
        this.moved = true;
      }
      this.pinch = { distance, x: mx, y: my };
      for (const q of this.pointers.values()) q.moved = true;
      return;
    }
    if (!p.moved || (touch && !this.free)) return;
    this.setCam(this.bounded({ ...this.cam, x: this.cam.x - dx / this.cam.k, y: this.cam.y - dy / this.cam.k }));
    this.moved = true;
  };

  private onUp = (e: PointerEvent): void => {
    const p = this.pointers.get(e.pointerId);
    this.pointers.delete(e.pointerId);
    this.pinch = null;
    if (!p) return;
    this.overlay.style.cursor = "grab";
    if (e.type === "pointerup" && !p.moved && this.pointers.size === 0 && performance.now() - p.at < 600) {
      const hit = this.pickAt(p.x, p.y, p.type === "touch");
      this.handlers.onSelect(hit >= 0 ? hit : null);
    }
    this.dirty = true;
  };

  private onLeave = (): void => {
    if (this.pointers.size === 0) this.setHover(null);
  };

  private onWheel = (e: WheelEvent): void => {
    if (!this.free && !e.ctrlKey && !e.metaKey) {
      this.handlers.onHint("wheel");
      return;
    }
    e.preventDefault();
    const [x, y] = this.at(e);
    const delta = e.deltaY * (e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? this.height : 1);
    const factor = Math.exp(-Math.max(-40, Math.min(40, delta)) * 0.0075);
    this.anim = null;
    this.setCam(this.bounded(zoomAround(this.cam, this.width, this.height, x, y, this.cam.k * factor)));
    this.moved = true;
  };

  private onDouble = (e: MouseEvent): void => {
    const [x, y] = this.at(e);
    this.moveTo(zoomAround(this.cam, this.width, this.height, x, y, this.cam.k * 2));
  };

  private onKey = (e: KeyboardEvent): void => {
    const step = 70 / this.cam.k;
    const pan = (dx: number, dy: number) => this.moveTo({ ...this.cam, x: this.cam.x + dx, y: this.cam.y + dy }, true);
    if (e.key === "ArrowLeft") pan(-step, 0);
    else if (e.key === "ArrowRight") pan(step, 0);
    else if (e.key === "ArrowUp") pan(0, -step);
    else if (e.key === "ArrowDown") pan(0, step);
    else if (e.key === "+" || e.key === "=") this.zoomBy(1.5);
    else if (e.key === "-") this.zoomBy(1 / 1.5);
    else if (e.key === "0") this.reset();
    else return;
    e.preventDefault();
  };

  private listen(): void {
    const o = this.overlay;
    o.style.touchAction = this.free ? "none" : "pan-y";
    o.style.cursor = "grab";
    o.addEventListener("pointerdown", this.onDown);
    o.addEventListener("pointermove", this.onMove);
    o.addEventListener("pointerup", this.onUp);
    o.addEventListener("pointercancel", this.onUp);
    o.addEventListener("pointerleave", this.onLeave);
    o.addEventListener("wheel", this.onWheel, { passive: false });
    o.addEventListener("dblclick", this.onDouble);
    o.addEventListener("keydown", this.onKey);
  }

  private unlisten(): void {
    const o = this.overlay;
    o.removeEventListener("pointerdown", this.onDown);
    o.removeEventListener("pointermove", this.onMove);
    o.removeEventListener("pointerup", this.onUp);
    o.removeEventListener("pointercancel", this.onUp);
    o.removeEventListener("pointerleave", this.onLeave);
    o.removeEventListener("wheel", this.onWheel);
    o.removeEventListener("dblclick", this.onDouble);
    o.removeEventListener("keydown", this.onKey);
  }
}
