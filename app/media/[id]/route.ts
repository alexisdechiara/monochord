import { preferredFormat } from "@/lib/image-encode";
import { readMedia } from "@/lib/media";

/** An owner-uploaded picture, as AVIF or WebP depending on what the browser accepts. */
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const format = preferredFormat(request.headers.get("accept"));
  const body = (await readMedia(id, format)) ?? (format === "avif" ? await readMedia(id, "webp") : null);
  if (!body) return new Response("Not found", { status: 404 });
  const served = body[4] === 0x66 && body.subarray(4, 12).toString("latin1").includes("ftyp") ? "avif" : "webp";
  return new Response(new Uint8Array(body), {
    headers: {
      "Content-Type": `image/${served}`,
      // A media id never points at another picture.
      "Cache-Control": "public, max-age=31536000, immutable",
      Vary: "Accept",
    },
  });
}
