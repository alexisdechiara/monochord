/**
 * The Relations map as a still picture, for the share images
 * (`/og/relations.png`) and the overview: same places, sizes, colours and
 * strokes as the live map, worked out once on the server. Pure
 * (`lib/relations-picture.test.ts`). The drawing itself is an SVG without
 * any text; names come apart, placed, for the caller to write in its own
 * font (satori has no system font, and the page keeps real, readable text).
 */
import { EDGE_KINDS, type ArtistGraph, type EdgeKind } from "./artist-graph-types.ts";
import {
  CANVAS_BACKGROUND,
  EDGE_ALPHA,
  EDGE_COLORS,
  EDGE_STYLES,
  MIN_POINT_PX,
  arrange,
  fitCamera,
  galaxyColor,
  labelOrder,
  nameBudget,
  placeCaptions,
  placeLabels,
  pointPx,
  toScreen,
  type Padding,
  type Rect,
} from "./relations-view.ts";

export interface PictureText extends Rect {
  text: string;
  /** Side of the box the text leans on, towards its point. */
  align: "left" | "center" | "right";
}

export interface RelationsPicture {
  width: number;
  height: number;
  /** One path per kind of link, the faintest kinds first. */
  links: { kind: EdgeKind; d: string }[];
  dots: { x: number; y: number; r: number; color: string }[];
  /** Galaxy names, most played first. */
  galaxies: (PictureText & { color: string })[];
  /** Artist names, most played first. */
  artists: PictureText[];
}

/** From backdrop to subject: what is drawn last shows on top. */
const DRAW_ORDER: readonly EdgeKind[] = ["genre", "similar", "session", "member", "collab"];
/** Links bend by this share of their length, like on the live map. */
const BEND = 0.12;
/** Links over the whole map are a backdrop. */
const LINK_FADE = 0.55;
/** Canvas pixels the live map's sizes are meant for: a larger picture draws everything larger. */
const REFERENCE_WIDTH = 900;
const PORTRAIT_RATIO = 1.15;
const DASHES = ["", "6 5", "1 5"] as const;
/** A name in a galaxy title follows its dot, this many font sizes further. */
export const TITLE_INDENT = 0.9;

const round = (n: number) => Math.round(n * 10) / 10;

/** Rough width of a text: no font to measure with here, so on the generous side. */
export function estimateTextWidth(text: string, size: number): number {
  let em = 0;
  for (const ch of text) {
    const code = ch.codePointAt(0)!;
    if (code >= 0x1100) em += 1.05;
    else if (/[\sil.,'’|!:;()·-]/.test(ch)) em += 0.32;
    else if (/[A-ZÀ-ÝMWmw@&]/.test(ch)) em += 0.74;
    else em += 0.58;
  }
  return em * size;
}

export function relationsPicture(opts: {
  graph: Pick<ArtistGraph, "nodes" | "edges" | "communities" | "unit">;
  width: number;
  height: number;
  /** Room kept around the map, for the picture's own title. */
  pad: Padding;
  /** Galaxies to name, most played first (`galaxyTitles`). */
  titles: readonly { c: number; text: string }[];
  titleSize: number;
  /** 0 leaves artists unnamed. */
  nameSize: number;
}): RelationsPicture {
  const { graph, width, height, pad, titles, titleSize, nameSize } = opts;
  const counts = graph.nodes.map((n) => n.listens);
  const { positions, radii, all } = arrange(graph, counts, height > width * PORTRAIT_RATIO);
  const cam = fitCamera(all, width, height, pad);
  const spots = graph.nodes.map((_, i) => toScreen(cam, width, height, positions[i * 2], positions[i * 2 + 1]));
  const scale = Math.max(0.6, Math.min(width, height * 1.6) / REFERENCE_WIDTH);
  const at = (i: number) => spots[i];
  const radius = (i: number) => Math.max(pointPx(radii[i], cam.k), MIN_POINT_PX * scale) / 2;

  const paths = new Map<EdgeKind, string[]>();
  for (const [a, b, k] of graph.edges) {
    const kind = EDGE_KINDS[k];
    if (!kind || !spots[a] || !spots[b]) continue;
    const [[ax, ay], [bx, by]] = [spots[a], spots[b]];
    const [mx, my] = [(ax + bx) / 2 - (by - ay) * BEND, (ay + by) / 2 + (bx - ax) * BEND];
    const list = paths.get(kind) ?? [];
    list.push(`M${round(ax)} ${round(ay)}Q${round(mx)} ${round(my)} ${round(bx)} ${round(by)}`);
    paths.set(kind, list);
  }

  const members: number[][] = graph.communities.map(() => []);
  graph.nodes.forEach((n, i) => members[n.c]?.push(i));
  const lineOf = (size: number) => Math.round(size * 1.3);
  const texts = new Map(titles.map((title) => [title.c, title.text]));
  const frame = { minX: 8, minY: pad.top * 0.5, maxX: width - 8, maxY: height - pad.bottom * 0.5 };
  const inFrame = (r: Rect) => r.x >= frame.minX && r.x + r.w <= frame.maxX && r.y >= frame.minY && r.y + r.h <= frame.maxY;
  const placedTitles = placeCaptions({
    captions: titles.map((title) => ({
      c: title.c,
      w: titleSize * TITLE_INDENT + estimateTextWidth(title.text, titleSize),
      members: members[title.c] ?? [],
    })),
    height: lineOf(titleSize),
    count: graph.nodes.length,
    at,
    radius,
    frame,
  }).filter(inFrame);

  const budget = nameSize > 0 ? Math.round(nameBudget(width, height, 1) * (12 / nameSize) ** 2) : 0;
  const placedNames = placeLabels({
    order: labelOrder(counts, budget),
    count: graph.nodes.length,
    at,
    radius,
    width: (i) => estimateTextWidth(graph.nodes[i].name, nameSize),
    height: lineOf(nameSize),
    fixed: placedTitles,
    mayCover: (i, j) => radius(j) < 0.5 * radius(i),
  }).filter(inFrame);

  return {
    width,
    height,
    links: DRAW_ORDER.flatMap((kind) => (paths.has(kind) ? [{ kind, d: paths.get(kind)!.join("") }] : [])),
    dots: graph.nodes.map((n, i) => ({
      x: round(spots[i][0]),
      y: round(spots[i][1]),
      r: round(radius(i)),
      color: galaxyColor(graph, n.c),
    })),
    galaxies: placedTitles.map(({ c, x, y, w, h }) => ({
      x, y, w, h,
      text: texts.get(c) ?? "",
      color: galaxyColor(graph, c),
      align: "center",
    })),
    artists: placedNames.map(({ index, x, y, w, h }) => {
      const off = x + w / 2 - spots[index][0];
      return { x, y, w, h, text: graph.nodes[index].name, align: Math.abs(off) < 1 ? "center" : off > 0 ? "left" : "right" };
    }),
  };
}

/** The picture without its names. Holds nothing but numbers and colours of ours. */
export function pictureSvg(picture: RelationsPicture, background: string = CANVAS_BACKGROUND): string {
  const { width, height, links, dots } = picture;
  const stroke = Math.max(1, Math.min(width, height * 1.6) / REFERENCE_WIDTH);
  const lines = links.map(({ kind, d }) => {
    const dash = DASHES[EDGE_STYLES[kind]];
    const dashes = dash
      ? ` stroke-linecap="round" stroke-dasharray="${dash.split(" ").map((n) => round(Number(n) * stroke)).join(" ")}"`
      : "";
    return `<path d="${d}" stroke="${EDGE_COLORS[kind]}" stroke-opacity="${round(EDGE_ALPHA[kind] * LINK_FADE * 100) / 100}"${dashes}/>`;
  });
  const points = dots.map((p) => `<circle cx="${p.x}" cy="${p.y}" r="${p.r}" fill="${p.color}"/>`);
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">` +
    `<rect width="${width}" height="${height}" fill="${background}"/>` +
    `<g fill="none" stroke-width="${round(stroke)}">${lines.join("")}</g>${points.join("")}</svg>`
  );
}
