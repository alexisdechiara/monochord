import "server-only";

import { ImageResponse } from "next/og";
import { getLocale, getTranslations } from "next-intl/server";
import { getArtistGraph } from "./artist-graph";
import type { ArtistGraph } from "./artist-graph-types";
import { nameParams } from "./i18n/elision";
import { profileOgImage } from "./og-profile";
import { ownerUsername } from "./owner-name";
import { pictureSvg, relationsPicture, type PictureText, type RelationsPicture } from "./relations-picture";
import { CANVAS_BACKGROUND, galaxyLabel, galaxyTitles } from "./relations-view";
import { PICTURE_FORMATS, type PictureFormat } from "./share";
import { shortMemo } from "./short-memo";

/**
 * The Relations map as pictures, drawn on the server from the stored
 * graph: PNGs to share (`/og/relations.png`) and the overview's figure.
 * Each is kept in memory for a build of the map, a language and a shape.
 */

const MEMO_MS = 10 * 60_000;

/** The overview's figure: wide, or tall on a narrow card. Its names are HTML, over a text-free SVG. */
export const FIGURES = {
  wide: { width: 1100, height: 500, titleSize: 15, nameSize: 0, pad: { left: 24, right: 24, top: 30, bottom: 30 } },
  compact: { width: 360, height: 440, titleSize: 13, nameSize: 0, pad: { left: 12, right: 12, top: 26, bottom: 44 } },
} as const;
export type FigureShape = keyof typeof FIGURES;

async function titlesOf(graph: ArtistGraph) {
  const [t, locale] = await Promise.all([getTranslations("Relations"), getLocale()]);
  return galaxyTitles(graph, graph.nodes.map((n) => n.listens), graph.communities.map((_, c) => galaxyLabel(t, graph, c)), locale);
}

/** The overview's figure, or null while there is no map. */
export async function relationsFigure(
  shape: FigureShape,
): Promise<{ graph: ArtistGraph; picture: RelationsPicture } | null> {
  const { graph } = await getArtistGraph();
  if (!graph || graph.nodes.length === 0) return null;
  const titles = await titlesOf(graph);
  const picture = await shortMemo.get(`relations-figure:${shape}:${await getLocale()}:${graph.builtAt}`, MEMO_MS, async () =>
    relationsPicture({ graph, titles, ...FIGURES[shape] }),
  );
  return { graph, picture };
}

const LAYOUT: Record<
  PictureFormat,
  { titleSize: number; nameSize: number; heading: number; sub: number; pad: { left: number; right: number; top: number; bottom: number }; edge: number }
> = {
  // The words stand beside the map, which then has the whole height.
  landscape: { titleSize: 21, nameSize: 16, heading: 46, sub: 22, edge: 52, pad: { left: 400, right: 44, top: 46, bottom: 46 } },
  square: { titleSize: 25, nameSize: 19, heading: 50, sub: 25, edge: 56, pad: { left: 40, right: 40, top: 215, bottom: 125 } },
  // Stories keep about 250 px clear at both ends for the app's own buttons.
  story: { titleSize: 28, nameSize: 22, heading: 60, sub: 30, edge: 72, pad: { left: 50, right: 50, top: 470, bottom: 390 } },
};

function Text({ box, size, color }: { box: PictureText; size: number; color: string }) {
  return (
    <div
      style={{
        position: "absolute",
        left: box.x,
        top: box.y,
        width: box.w,
        height: box.h,
        display: "flex",
        alignItems: "center",
        justifyContent: box.align === "center" ? "center" : box.align === "left" ? "flex-start" : "flex-end",
        fontSize: size,
        color,
        whiteSpace: "nowrap",
        textShadow: `0 0 4px ${CANVAS_BACKGROUND}, 0 0 4px ${CANVAS_BACKGROUND}`,
      }}
    >
      {box.text}
    </div>
  );
}

async function render(graph: ArtistGraph, format: PictureFormat): Promise<ArrayBuffer> {
  const [t, titles] = await Promise.all([getTranslations("Relations"), titlesOf(graph)]);
  const { width, height } = PICTURE_FORMATS[format];
  const { titleSize, nameSize, heading, sub, pad, edge } = LAYOUT[format];
  const picture = relationsPicture({ graph, titles, width, height, pad, titleSize, nameSize });
  const svg = `data:image/svg+xml;base64,${Buffer.from(pictureSvg(picture)).toString("base64")}`;
  const story = format === "story";
  const beside = format === "landscape";
  const image = new ImageResponse(
    (
      <div style={{ width, height, display: "flex", position: "relative", backgroundColor: CANVAS_BACKGROUND, color: "#fafafa" }}>
        {/* eslint-disable-next-line @next/next/no-img-element, jsx-a11y/alt-text */}
        <img src={svg} width={width} height={height} style={{ position: "absolute", left: 0, top: 0 }} />
        {picture.artists.map((name, i) => (
          <Text key={`a${i}`} box={name} size={nameSize} color="#c9c9d1" />
        ))}
        {picture.galaxies.map((title) => (
          <div
            key={title.text}
            style={{
              position: "absolute",
              left: title.x,
              top: title.y,
              width: title.w,
              height: title.h,
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              gap: titleSize * 0.4,
              fontSize: titleSize,
              whiteSpace: "nowrap",
              textShadow: `0 0 5px ${CANVAS_BACKGROUND}, 0 0 5px ${CANVAS_BACKGROUND}`,
            }}
          >
            <div style={{ width: titleSize * 0.5, height: titleSize * 0.5, borderRadius: 999, backgroundColor: title.color }} />
            {title.text}
          </div>
        ))}
        <div
          style={{
            position: "absolute",
            left: edge,
            top: story ? 270 : edge * 0.8,
            width: beside ? pad.left - edge : width - edge * 2,
            display: "flex",
            flexDirection: "column",
            gap: sub * 0.5,
          }}
        >
          <span style={{ fontSize: heading, letterSpacing: -1, lineHeight: 1.1 }}>
            {t("picture.title", nameParams("name", ownerUsername()))}
          </span>
          <span style={{ fontSize: sub, color: "#a3a3a3" }}>
            {t("summary", { artists: graph.nodes.length, links: graph.edges.length })}
          </span>
        </div>
        <div
          style={{ position: "absolute", left: edge, bottom: story ? 270 : edge * 0.8, display: "flex", alignItems: "baseline", gap: sub * 0.5 }}
        >
          <span style={{ fontSize: heading * 0.72, letterSpacing: -1 }}>Monochord</span>
          <span style={{ fontSize: sub, color: "#a3a3a3" }}>ListenBrainz</span>
        </div>
      </div>
    ),
    { width, height },
  );
  return image.arrayBuffer();
}

/** `/og/relations.png?format=`. Never throws: without a map, or if drawing fails, the plain profile card. */
export async function relationsOgImage(format: PictureFormat): Promise<Response> {
  try {
    const { graph } = await getArtistGraph();
    if (graph && graph.nodes.length > 0) {
      const key = `relations-png:${format}:${await getLocale()}:${graph.builtAt}`;
      const png = await shortMemo.get(key, MEMO_MS, () => render(graph, format));
      return new Response(png, {
        headers: { "Content-Type": "image/png", "Cache-Control": "public, max-age=600, stale-while-revalidate=3600" },
      });
    }
  } catch (err) {
    console.warn("[relations] picture failed:", err instanceof Error ? err.message : err);
  }
  return profileOgImage({ page: "relations" });
}

/** `/og/relations.svg?shape=`: the overview's figure without its names. */
export async function relationsSvg(shape: FigureShape): Promise<Response> {
  const figure = await relationsFigure(shape).catch(() => null);
  if (!figure) return new Response("Not found", { status: 404, headers: { "Cache-Control": "no-store" } });
  return new Response(pictureSvg(figure.picture), {
    headers: {
      "Content-Type": "image/svg+xml",
      // The page asks for one build of the map (`v`), which never changes.
      "Cache-Control": "public, max-age=86400, stale-while-revalidate=604800",
    },
  });
}
