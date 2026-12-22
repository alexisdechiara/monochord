import { test } from "node:test";
import assert from "node:assert/strict";
import { EDGE_KINDS, type ArtistGraph, type GraphEdge, type GraphNode } from "./artist-graph-types.ts";
import { estimateTextWidth, pictureSvg, relationsPicture } from "./relations-picture.ts";
import { rectsMeet } from "./relations-view.ts";

// Two galaxies of 20 artists, side by side.
const nodes: GraphNode[] = Array.from({ length: 40 }, (_, i) => {
  const c = i < 20 ? 0 : 1;
  const angle = i * 2.4;
  const reach = 90 * Math.sqrt((i % 20) + 1);
  return {
    id: `id${i}`, name: `<Artist & "${i}">`, listens: 400 - i * 9, genres: [], themes: [], c, first: 0,
    x: (c ? 1500 : 0) + Math.cos(angle) * reach,
    y: Math.sin(angle) * reach,
  };
});
const edges: GraphEdge[] = nodes.slice(1).map((_, i) => [i, i + 1, i % EDGE_KINDS.length, 0.8]);
const graph = {
  nodes, edges, unit: 60,
  communities: [0, 1].map((c) => ({ label: `g${c}`, size: 20, listens: 100, lead: [c * 20] })),
} as unknown as ArtistGraph;
const pad = { left: 40, right: 40, top: 150, bottom: 50 };
const titles = [{ c: 0, text: "Chanson" }, { c: 1, text: "Hip hop" }];

for (const [name, width, height] of [["landscape", 1200, 630], ["square", 1080, 1080], ["story", 1080, 1920]] as const) {
  test(`the ${name} picture holds the whole map, with names that don't meet`, () => {
    const p = relationsPicture({ graph, width, height, pad, titles, titleSize: 22, nameSize: 17 });
    assert.equal(p.dots.length, 40);
    for (const d of p.dots) {
      assert.ok(d.x - d.r >= pad.left - 4 && d.x + d.r <= width - pad.right + 4, `x ${d.x}`);
      assert.ok(d.y - d.r >= pad.top - 4 && d.y + d.r <= height - pad.bottom + 4, `y ${d.y}`);
    }
    assert.deepEqual(p.galaxies.map((g) => g.text), ["Chanson", "Hip hop"]);
    assert.ok(p.artists.length > 5);
    const texts = [...p.galaxies, ...p.artists];
    texts.forEach((a, i) => texts.slice(i + 1).forEach((b) => assert.ok(!rectsMeet({ ...a, h: a.h - 3 }, { ...b, h: b.h - 3 }), `${a.text} / ${b.text}`)));
  });
}

test("the drawing holds shapes only: no name ever gets into the SVG", () => {
  const p = relationsPicture({ graph, width: 1100, height: 500, pad, titles, titleSize: 15, nameSize: 0 });
  assert.deepEqual(p.artists, []);
  const svg = pictureSvg(p);
  assert.equal((svg.match(/<circle /g) ?? []).length, 40);
  assert.equal((svg.match(/<path /g) ?? []).length, EDGE_KINDS.length);
  assert.ok(!/Artist|Chanson|text|NaN|undefined/.test(svg));
});

test("wide scripts count for more than thin letters", () => {
  assert.ok(estimateTextWidth("宇多田", 10) > 30);
  assert.ok(estimateTextWidth("illi", 10) < estimateTextWidth("MMMM", 10));
});
