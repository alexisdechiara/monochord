// Run with: npm run test:unit   (node --test, native TypeScript)
import test from "node:test";
import assert from "node:assert/strict";
import {
  arrange,
  bridges,
  buildPickIndex,
  clampCamera,
  cosmosPositions,
  cosmosTransform,
  EDGE_STYLES,
  fitCamera,
  fold,
  galaxyBoxes,
  galaxyColor,
  galaxyMembers,
  galaxyName,
  galaxyRows,
  labelOrder,
  lensAvailable,
  lensColors,
  linkArrays,
  linkFade,
  linksOf,
  linksWithin,
  nameBudget,
  neighbours,
  onCanvas,
  OTHER_GALAXY_COLOR,
  periodCounts,
  pickPoint,
  placeCaptions,
  rectsMeet,
  placeLabels,
  pointPx,
  rampColor,
  searchNodes,
  toScreen,
  toWorld,
  UNLINKED_COLOR,
  zoomAround,
  zoomScale,
  GALAXY_COLORS,
  MIN_POINT_PX,
} from "./relations-view.ts";
import { GRAPH_SPACE, type ArtistGraph, type GraphNode } from "./artist-graph-types.ts";

const YEAR = 31_557_600;
const node = (id: string, name: string, listens: number, c: number, x: number, y: number, extra: Partial<GraphNode> = {}): GraphNode => ({
  id,
  name,
  listens,
  genres: [],
  themes: [],
  c,
  x,
  y,
  first: 50 * YEAR,
  ...extra,
});
const graph: ArtistGraph = {
  v: 2,
  builtAt: 0,
  nodes: [
    node("a", "Angèle", 50, 0, 1800, 2000, { first: 49 * YEAR, begin: 1995 }),
    node("b", "Stromae", 30, 0, 2000, 2000, { first: 51 * YEAR, begin: 1985 }),
    node("c", "Big Thief", 10, 1, 2600, 2100, { first: 55 * YEAR, begin: 2015 }),
    node("d", "Lone", 2, 2, 0, 0, { first: 56 * YEAR }),
    node("e", "Solo", 6, 2, 0, 0),
  ],
  // genre a-b, collab a-b, similar b-c, session a-c
  edges: [
    [0, 1, 0, 0.8],
    [0, 1, 1, 1],
    [1, 2, 3, 0.4],
    [0, 2, 4, 0.5],
  ],
  communities: [
    { label: "pop", size: 2, listens: 80, lead: [0, 1] },
    { label: "", size: 1, listens: 10, lead: [2] },
    { label: "", size: 2, listens: 8, lead: [4, 3], unlinked: true },
  ],
  themes: [],
  unit: 60,
};
const ALL = new Set(["genre", "collab", "member", "similar", "session"] as const);
const allCounts = graph.nodes.map((n) => n.listens);

function overlaps(a: { positions: Float32Array; radii: Float32Array }): number {
  let n = 0;
  for (let i = 0; i < a.radii.length; i++)
    for (let j = i + 1; j < a.radii.length; j++) {
      const d = Math.hypot(a.positions[i * 2] - a.positions[j * 2], a.positions[i * 2 + 1] - a.positions[j * 2 + 1]);
      if (d < a.radii[i] + a.radii[j] - 0.01) n++;
    }
  return n;
}

test("arrange: linked artists keep their place, the unlinked ones sit beside the map", () => {
  const a = arrange(graph, allCounts, false);
  assert.deepEqual([...a.positions.slice(0, 6)], [1800, 2000, 2000, 2000, 2600, 2100]);
  assert.equal(a.radii[0], 60);
  assert.ok(a.radii[3] < a.radii[4] && a.radii[4] < a.radii[2]);
  assert.ok(a.loose);
  assert.ok(a.loose.minX > a.map.maxX, "the unlinked disc starts right of the map");
  assert.ok(a.all.maxX >= a.loose.maxX && a.all.minX <= a.map.minX);
  // The most played of the unlinked ones is at the centre of their disc.
  assert.ok(Math.abs(a.positions[4 * 2 + 1] - (a.map.minY + a.map.maxY) / 2) < 40);
  assert.equal(overlaps(a), 0);
});

test("arrange: a tall screen mirrors the map and puts the unlinked artists under it", () => {
  const a = arrange(graph, allCounts, true);
  assert.deepEqual([...a.positions.slice(0, 4)], [2000, 1800, 2000, 2000]);
  assert.ok(a.loose && a.loose.minY > a.map.maxY);
});

test("arrange: a period that makes a point bigger pushes its neighbours instead of covering them", () => {
  const tight: ArtistGraph = {
    ...graph,
    nodes: [node("a", "A", 100, 0, 2000, 2000), node("b", "B", 4, 0, 2085, 2000), node("c", "C", 4, 0, 2000, 2085)],
    edges: [],
    communities: [{ label: "pop", size: 3, listens: 108, lead: [0, 1, 2] }],
  };
  assert.equal(overlaps(arrange(tight, [100, 4, 4], false)), 0);
  // Over the period, B is the most played: it takes the biggest radius.
  const recent = arrange(tight, [2, 40, 1], false);
  assert.equal(recent.radii[1], 60);
  assert.equal(overlaps(recent), 0);
  assert.ok(recent.loose === null);
});

test("arrange: only unlinked artists, or none at all", () => {
  const lonely: ArtistGraph = { ...graph, nodes: [node("d", "Lone", 2, 0, 0, 0)], edges: [], communities: [{ label: "", size: 1, listens: 2, lead: [0], unlinked: true }] };
  const a = arrange(lonely, [2], false);
  assert.deepEqual([...a.positions], [GRAPH_SPACE / 2, GRAPH_SPACE / 2]);
  assert.ok(Number.isFinite(a.all.minX) && a.all.maxX > a.all.minX);
  const none = arrange({ ...graph, nodes: [], communities: [] }, [], false);
  assert.ok(Number.isFinite(none.all.minX));
});

test("galaxyBoxes: one box per galaxy, around its points", () => {
  const a = arrange(graph, allCounts, false);
  const boxes = galaxyBoxes(graph, a);
  assert.equal(boxes.length, 3);
  assert.equal(boxes[0]!.minX, 1800 - 60);
  assert.ok(boxes[0]!.maxX > 2000);
  assert.deepEqual(galaxyBoxes({ ...graph, communities: [...graph.communities, { label: "x", size: 0, listens: 0, lead: [] }] }, a)[3], null);
});

test("camera: fit shows the whole box inside the padding", () => {
  const box = { minX: 1000, minY: 1500, maxX: 3000, maxY: 2500 };
  const pad = { left: 20, right: 60, top: 30, bottom: 50 };
  const cam = fitCamera(box, 800, 600, pad);
  const [x0, y0] = toScreen(cam, 800, 600, box.minX, box.minY);
  const [x1, y1] = toScreen(cam, 800, 600, box.maxX, box.maxY);
  assert.ok(y0 >= 30 - 1e-6 && y1 <= 550 + 1e-6);
  // Limited by the width here: it touches both paddings.
  assert.ok(Math.abs(x0 - 20) < 1e-6 && Math.abs(x1 - 740) < 1e-6);
  // And sits in the middle of the padded height.
  assert.ok(Math.abs((y0 + y1) / 2 - (30 + 550) / 2) < 1e-6);
});

test("camera: screen and layout coordinates round-trip, zooming keeps the pointed place still", () => {
  const cam = { x: 2100, y: 1900, k: 0.4 };
  const [sx, sy] = toScreen(cam, 900, 500, 2500, 1700);
  const [wx, wy] = toWorld(cam, 900, 500, sx, sy);
  assert.ok(Math.abs(wx - 2500) < 1e-9 && Math.abs(wy - 1700) < 1e-9);
  const zoomed = zoomAround(cam, 900, 500, 120, 80, 1.3);
  assert.equal(zoomed.k, 1.3);
  const before = toWorld(cam, 900, 500, 120, 80);
  const after = toWorld(zoomed, 900, 500, 120, 80);
  assert.ok(Math.abs(before[0] - after[0]) < 1e-9 && Math.abs(before[1] - after[1]) < 1e-9);
});

test("camera: clamped to the content and to the zoom bounds", () => {
  const box = { minX: 1000, minY: 1000, maxX: 3000, maxY: 2000 };
  assert.deepEqual(clampCamera({ x: 50, y: 5000, k: 99 }, box, 0.2, 4), { x: 1000, y: 2000, k: 4 });
  assert.deepEqual(clampCamera({ x: 1500, y: 1500, k: 0.01 }, box, 0.2, 4), { x: 1500, y: 1500, k: 0.2 });
});

test("camera: the cosmos.gl transform puts points where toScreen says", () => {
  const cam = { x: 1700, y: 2300, k: 0.37 };
  const [w, h] = [1000, 640];
  const t = cosmosTransform(cam, w, h);
  const sent = cosmosPositions(Float32Array.from([2500, 1700, 100, 4000]));
  for (let i = 0; i < 2; i++) {
    const [x, y] = [[2500, 1700], [100, 4000]][i];
    // cosmos.gl's documented mapping (d3-zoom convention, space y up, origin at the centre of the space).
    const cx = t.k * (sent[i * 2] - GRAPH_SPACE / 2 + w / 2) + t.x;
    const cy = t.k * (GRAPH_SPACE / 2 - sent[i * 2 + 1] + h / 2) + t.y;
    const [sx, sy] = toScreen(cam, w, h, x, y);
    assert.ok(Math.abs(cx - sx) < 1e-6 && Math.abs(cy - sy) < 1e-6, `${cx},${cy} vs ${sx},${sy}`);
  }
});

test("sizes: a floor when the whole map shows, slower growth than the map when zooming in", () => {
  assert.equal(pointPx(60, 0.25), 30);
  assert.equal(pointPx(4, 0.1), MIN_POINT_PX);
  assert.equal(zoomScale(1), 1);
  assert.equal(zoomScale(0.5), 0.5);
  assert.ok(zoomScale(4) > 1 && zoomScale(4) < 4);
  assert.equal(zoomScale(-1), 0);
});

test("picking: the point under the pointer, with some reach, the nearest edge winning", () => {
  const positions = Float32Array.from([100, 100, 160, 100, 900, 900]);
  const radii = [20, 10, 30];
  const index = buildPickIndex(positions, 60);
  const pick = (x: number, y: number, slop = 4) => pickPoint(index, x, y, 30 + slop, (i) => radii[i], slop);
  assert.equal(pick(105, 95), 0);
  assert.equal(pick(152, 100), 1);
  assert.equal(pick(123, 100), 0, "within reach of the first one's edge");
  assert.equal(pick(400, 400), -1);
  assert.equal(pick(936, 900), -1);
  assert.equal(pick(936, 900, 14), 2, "a finger reaches further");
});

test("labels: important first, never over a name or a point, under the point when there is room", () => {
  // Three points in a row, close together, and one far away.
  const pts: [number, number, number][] = [
    [100, 100, 10],
    [130, 100, 10],
    [160, 100, 10],
    [500, 300, 6],
  ];
  const placed = placeLabels({
    order: [1, 0, 2, 3],
    count: pts.length,
    at: (i) => [pts[i][0], pts[i][1]],
    radius: (i) => pts[i][2],
    width: () => 60,
    height: 14,
  });
  const by = new Map(placed.map((p) => [p.index, p]));
  assert.equal(by.get(1)!.anchor, 0, "the most important one gets the place under its point");
  assert.equal(by.get(3)!.anchor, 0);
  // No two names overlap.
  for (let i = 0; i < placed.length; i++)
    for (let j = i + 1; j < placed.length; j++) {
      const a = placed[i], b = placed[j];
      assert.ok(a.x + a.w <= b.x || b.x + b.w <= a.x || a.y + a.h <= b.y || b.y + b.h <= a.y, `${a.index} over ${b.index}`);
    }
  // No name covers another point.
  for (const p of placed)
    pts.forEach(([x, y, r], i) => {
      if (i === p.index) return;
      const dx = Math.max(p.x - x, 0, x - p.x - p.w);
      const dy = Math.max(p.y - y, 0, y - p.y - p.h);
      assert.ok(Math.hypot(dx, dy) >= r, `name ${p.index} over point ${i}`);
    });
  // The neighbours had to look elsewhere than under their point.
  assert.notEqual(by.get(0)?.anchor ?? -1, 0);
});

test("labels: taken rectangles are avoided, the last position is kept when it still fits, the limit holds", () => {
  const at = () => [200, 200] as const;
  const one = (extra: object) => placeLabels({ order: [0], count: 1, at, radius: () => 8, width: () => 50, height: 12, ...extra });
  assert.equal(one({})[0].anchor, 0);
  assert.equal(one({ fixed: [{ x: 150, y: 210, w: 100, h: 20 }] })[0].anchor, 1);
  assert.equal(one({ previous: new Map([[0, 2]]) })[0].anchor, 2);
  const many = placeLabels({
    order: [0, 1, 2],
    count: 3,
    at: (i) => [i * 400, 0],
    radius: () => 5,
    width: () => 40,
    height: 12,
    limit: 2,
  });
  assert.deepEqual(many.map((p) => p.index), [0, 1]);
});

test("labels: with no free spot, a name may hide much smaller or dimmed points, the fewest possible", () => {
  // A big point ringed by small ones: every spot around it covers something.
  const pts: [number, number, number][] = [[300, 300, 16]];
  for (let k = 0; k < 24; k++) {
    const a = (k / 24) * 2 * Math.PI;
    pts.push([300 + 27 * Math.cos(a), 300 + 27 * Math.sin(a), 3]);
  }
  const base = {
    order: [0],
    count: pts.length,
    at: (i: number) => [pts[i][0], pts[i][1]] as const,
    radius: (i: number) => pts[i][2],
    width: () => 40,
    height: 14,
  };
  assert.equal(placeLabels(base).length, 0, "nowhere to go without permission");
  const placed = placeLabels({ ...base, mayCover: (i, j) => pts[j][2] < 0.62 * pts[i][2] });
  assert.equal(placed.length, 1);
  assert.equal(placeLabels({ ...base, mayCover: () => false }).length, 0);
  // A free corner beats covering a point: clear one and the name goes there.
  const open = pts.filter(([x, y], i) => i === 0 || !(x > 305 && y > 305));
  const free = placeLabels({ ...base, count: open.length, at: (i) => [open[i][0], open[i][1]], radius: (i) => open[i][2], mayCover: () => true });
  assert.equal(free[0].anchor, 4);
});

test("captions: along the upper edge of their galaxy, clear of points, of each other and of the frame", () => {
  // Two galaxies side by side; the second one's top edge is crowded by the first.
  const pts: [number, number, number][] = [];
  const members: number[][] = [[], []];
  for (let k = 0; k < 40; k++) {
    const a = k * 2.4, d = 8 * Math.sqrt(k);
    members[0].push(pts.push([150 + d * Math.cos(a), 150 + d * Math.sin(a), 3]) - 1);
    members[1].push(pts.push([300 + d * Math.cos(a), 170 + d * Math.sin(a), 3]) - 1);
  }
  const base = {
    captions: members.map((m, c) => ({ c, w: 70, members: m })),
    height: 14,
    count: pts.length,
    at: (i: number) => [pts[i][0], pts[i][1]] as const,
    radius: (i: number) => pts[i][2],
  };
  const under = (r: { x: number; y: number; w: number; h: number }) =>
    pts.filter(([x, y, rad]) => {
      const dx = Math.max(r.x - x, 0, x - r.x - r.w);
      const dy = Math.max(r.y - y, 0, y - r.y - r.h);
      return Math.hypot(dx, dy) < rad;
    }).length;
  const placed = placeCaptions(base);
  assert.deepEqual(placed.map((p) => p.c), [0, 1]);
  for (const p of placed) {
    assert.equal(under(p), 0, `caption ${p.c} hides a point`);
    assert.ok(p.y < 150, "above its galaxy");
  }
  // A frame that cuts the top off sends the names elsewhere, still inside it.
  const frame = { minX: 0, minY: 95, maxX: 500, maxY: 400 };
  for (const p of placeCaptions({ ...base, frame })) assert.ok(p.y >= 95 && p.y + p.h <= 400);
  // Same input, same place; and the spot it had is kept.
  const again = placeCaptions({ ...base, previous: new Map(placed.map((p) => [p.c, p.spot])) });
  assert.deepEqual(again.map((p) => p.spot), placed.map((p) => p.spot));
  // Nothing to name.
  assert.deepEqual(placeCaptions({ ...base, captions: [{ c: 0, w: 50, members: [] }] }), []);
});

test("names and links follow the zoom: more names as the map opens up, links from backdrop to full", () => {
  assert.equal(nameBudget(900, 630, 1), 44);
  assert.equal(nameBudget(100, 100, 1), 8, "a floor on small screens");
  assert.equal(nameBudget(900, 630, 0.7), 44);
  assert.ok(nameBudget(900, 630, 3) > 350);
  assert.equal(linkFade(1), 0.5);
  assert.equal(linkFade(3), 1);
  assert.ok(linkFade(2) > 0.5 && linkFade(2) < 1);
  assert.equal(linkFade(0.5), 0.5);
});

test("labelOrder: the period's most played, silent artists left out, optionally within a set", () => {
  assert.deepEqual(labelOrder([5, 0, 9, 2], 10), [2, 0, 3]);
  assert.deepEqual(labelOrder([5, 0, 9, 2], 1), [2]);
  assert.deepEqual(labelOrder([5, 0, 9, 2], 10, [3, 1, 0]), [0, 3]);
});

test("colours: galaxies never cycle, ordered lenses run dark to light, unknown values are grey", () => {
  assert.equal(galaxyColor(graph, 2), UNLINKED_COLOR);
  assert.equal(galaxyColor(graph, 0), GALAXY_COLORS[0]);
  const many = { communities: Array.from({ length: GALAXY_COLORS.length + 2 }, () => ({ label: "x", size: 1, listens: 1, lead: [] })) };
  assert.equal(galaxyColor(many, GALAXY_COLORS.length), OTHER_GALAXY_COLOR);
  assert.equal(rampColor(0), "#1757ac");
  assert.equal(rampColor(1), "#cce3fd");
  assert.equal(rampColor(Number.NaN), "#1757ac");

  const own = lensColors(graph, "artist", (n) => `#${n.id.repeat(6)}`);
  assert.equal(own.colors[0], "#aaaaaa");
  assert.deepEqual(own.legend, []);

  const discovery = lensColors(graph, "discovery", () => "#000000");
  assert.deepEqual(discovery.legend.map((l) => l.value), [2019, 2020, 2021, 2022, 2023, 2024, 2025, 2026]);
  assert.equal(discovery.colors[0], "#1757ac");
  assert.equal(discovery.colors[3], "#cce3fd");
  assert.equal(discovery.unknown, false);

  const generation = lensColors(graph, "generation", () => "#000000");
  assert.deepEqual(generation.legend.map((l) => l.value), [1980, 1990, 2000, 2010]);
  assert.equal(generation.colors[1], "#1757ac");
  assert.equal(generation.colors[2], "#cce3fd");
  assert.equal(generation.colors[3], UNLINKED_COLOR);
  assert.equal(generation.unknown, true);
  assert.equal(lensAvailable(graph, "generation"), true);
  assert.equal(lensAvailable({ nodes: graph.nodes.map((n) => ({ ...n, begin: undefined })) }, "generation"), false);
  assert.equal(lensAvailable(graph, "discovery"), true);
});

test("colours: an artist's own colour is lightened until it shows on the dark canvas", () => {
  const contrast = (hex: string) => {
    const lum = (h: string) => {
      const [r, g, b] = [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
      return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    };
    return (lum(hex) + 0.05) / (lum("#0c0c12") + 0.05);
  };
  // Already bright: untouched.
  assert.equal(onCanvas("#f59e0b"), "#f59e0b");
  // Too dark: lightened, same hue family, now at 3:1 or more.
  const navy = onCanvas("#1e1b4b");
  assert.notEqual(navy, "#1e1b4b");
  assert.ok(contrast("#1e1b4b") < 3);
  assert.ok(contrast(navy) >= 3, `contrast ${contrast(navy)}`);
  assert.ok(parseInt(navy.slice(5, 7), 16) > parseInt(navy.slice(1, 3), 16), "still bluish");
  // Not a colour: the neutral grey.
  assert.equal(onCanvas("nope"), "#6b7280");
});

test("galaxies: named by genre, else after their most played artist; rows by the period's listens", () => {
  assert.deepEqual(galaxyName(graph, 0), { kind: "genre", label: "pop" });
  assert.deepEqual(galaxyName(graph, 1), { kind: "around", name: "Big Thief" });
  assert.deepEqual(galaxyName(graph, 2), { kind: "unlinked" });
  assert.deepEqual(galaxyName(graph, 9), { kind: "unnamed" });

  const rows = galaxyRows(graph, [0, 1, 30, 9, 0]);
  assert.deepEqual(rows.map((r) => r.index), [1, 0, 2], "the unlinked group stays last");
  assert.equal(rows[0].share, 0.75);
  assert.deepEqual(galaxyMembers(graph, [1, 5, 0, 0, 0], 0), [1, 0]);
});

test("bridges: artists linked to other galaxies by more than a genre", () => {
  const found = bridges(graph);
  // a-c (session) and b-c (similar) cross galaxies; a-b is inside one.
  assert.deepEqual(found.map((b) => b.index).sort(), [0, 1, 2]);
  assert.deepEqual(found.find((b) => b.index === 2)!.galaxies, [0]);
  assert.deepEqual(bridges({ ...graph, edges: [[0, 2, 0, 1]] }), [], "a shared genre is not a bridge");
});

test("links: five kinds, hidden ones transparent, each with its stroke", () => {
  const { links, colors, widths, styles } = linkArrays(graph, new Set(["collab", "session"] as const));
  assert.deepEqual([...links], [0, 1, 0, 1, 1, 2, 0, 2]);
  assert.equal(colors[3], 0, "genre hidden");
  assert.ok(colors[7] > 0.8, "collab shown");
  assert.equal(colors[11], 0, "similar hidden");
  assert.ok(colors[15] > 0);
  assert.ok(widths[0] < widths[1]);
  assert.deepEqual([...styles], [EDGE_STYLES.genre, EDGE_STYLES.collab, EDGE_STYLES.similar, EDGE_STYLES.session]);
  assert.notEqual(EDGE_STYLES.collab, EDGE_STYLES.member, "same hue, so the stroke tells them apart");
});

test("neighbours and their links follow the kinds shown", () => {
  const all = neighbours(graph, 0, ALL);
  assert.deepEqual(all.map((n) => n.index), [1, 2]);
  assert.deepEqual(all[0].kinds, ["genre", "collab"]);
  assert.deepEqual(neighbours(graph, 0, new Set(["genre"] as const)).map((n) => n.index), [1]);
  assert.deepEqual(linksOf(graph, 0, ALL), [0, 1, 3]);
  assert.deepEqual(linksOf(graph, 0, new Set(["session"] as const)), [3]);
  assert.deepEqual(linksWithin(graph, new Set([0, 1]), ALL), [0, 1]);
});

test("periods fall back to the whole history; search folds accents and ranks name starts first", () => {
  assert.deepEqual(periodCounts(graph, { "30d": [1, 2, 3, 4, 5] }, "30d"), [1, 2, 3, 4, 5]);
  assert.deepEqual(periodCounts(graph, { "30d": [1] }, "30d"), allCounts);
  assert.deepEqual(periodCounts(graph, null, "all"), allCounts);
  assert.equal(fold("Angèle "), "angele");
  assert.deepEqual(searchNodes(graph, "ang"), [0]);
  assert.deepEqual(searchNodes(graph, "o"), [1, 4, 3]);
  assert.deepEqual(searchNodes(graph, ""), []);
});

test("rectangles meet when they overlap or nearly touch", () => {
  const a = { x: 0, y: 0, w: 10, h: 10 };
  assert.equal(rectsMeet(a, { x: 5, y: 5, w: 10, h: 10 }), true);
  assert.equal(rectsMeet(a, { x: 11, y: 0, w: 10, h: 10 }), true);
  assert.equal(rectsMeet(a, { x: 30, y: 0, w: 10, h: 10 }), false);
  assert.equal(rectsMeet(a, { x: 0, y: 30, w: 10, h: 10 }), false);
});
