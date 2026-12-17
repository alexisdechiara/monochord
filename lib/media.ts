import "server-only";

import { randomBytes } from "node:crypto";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";

import { dataDir } from "@/lib/db";
import { encodeImage, probeImage, type EncodedFormat } from "@/lib/image-encode";
import { MAX_UPLOAD_BYTES, MEDIA_ID_RE } from "@/lib/page-layout";

/**
 * Pictures the owner uploads for their own blocks. Each upload is
 * converted once to AVIF and WebP (1600 px wide at most) and kept in
 * DATA_DIR/media; the original is not kept.
 */

export { MAX_UPLOAD_BYTES };
const MAX_WIDTH = 1600;

export const mediaDir = () => path.join(dataDir(), "media");
const mediaFile = (id: string, format: EncodedFormat) => path.join(mediaDir(), `${id}.${format}`);

export type UploadError = "tooBig" | "notImage";

export async function saveUpload(
  input: Buffer,
): Promise<{ ok: true; id: string; width: number; height: number } | { ok: false; error: UploadError }> {
  if (input.byteLength > MAX_UPLOAD_BYTES) return { ok: false, error: "tooBig" };
  const size = await probeImage(input);
  if (!size) return { ok: false, error: "notImage" };
  const id = randomBytes(9).toString("hex").slice(0, 16);
  let avif: Buffer;
  let webp: Buffer;
  try {
    [avif, webp] = await Promise.all([
      encodeImage(input, "avif", MAX_WIDTH),
      encodeImage(input, "webp", MAX_WIDTH),
    ]);
  } catch {
    return { ok: false, error: "notImage" };
  }
  await mkdir(mediaDir(), { recursive: true });
  await Promise.all([writeFile(mediaFile(id, "avif"), avif), writeFile(mediaFile(id, "webp"), webp)]);
  return { ok: true, id, width: Math.min(size.width, MAX_WIDTH), height: size.height };
}

export async function readMedia(id: string, format: EncodedFormat): Promise<Buffer | null> {
  if (!MEDIA_ID_RE.test(id)) return null;
  try {
    return await readFile(mediaFile(id, format));
  } catch {
    return null;
  }
}

export async function deleteMedia(id: string): Promise<void> {
  if (!MEDIA_ID_RE.test(id)) return;
  await Promise.all(
    (["avif", "webp"] as const).map((f) => rm(mediaFile(id, f), { force: true })),
  );
}
