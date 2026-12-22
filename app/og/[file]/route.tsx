import { profileOgImage } from "@/lib/og-profile";
import { FIGURES, relationsOgImage, relationsSvg, type FigureShape } from "@/lib/relations-picture-server";
import { SHARE_PAGES, parsePictureFormat, type SharePage } from "@/lib/share";

/**
 * Preview image of a profile page: `/og/<overview|listens|stats|loves|relations>.png`.
 * Relations is the map itself: `?format=<landscape|square|story>`, and
 * `/og/relations.svg?shape=<wide|compact>` for the overview's figure.
 */
export const dynamic = "force-dynamic";

export async function GET(req: Request, { params }: { params: Promise<{ file: string }> }) {
  const { file } = await params;
  const query = new URL(req.url).searchParams;
  if (file === "relations.svg") {
    const shape = query.get("shape") ?? "wide";
    if (!Object.hasOwn(FIGURES, shape)) return new Response("Not found", { status: 404 });
    return relationsSvg(shape as FigureShape);
  }
  const page = file.endsWith(".png") ? file.slice(0, -4) : "";
  if (!Object.hasOwn(SHARE_PAGES, page)) return new Response("Not found", { status: 404 });
  if (page === "relations") return relationsOgImage(parsePictureFormat(query.get("format")));
  return profileOgImage({ page: page as SharePage });
}
