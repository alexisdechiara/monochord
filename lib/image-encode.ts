import sharp, { type Sharp } from "sharp";

/**
 * One place that turns any picture into the two formats Monochord
 * serves: AVIF (smallest, for browsers that accept it) and WebP (the
 * fallback). Strips metadata, honours EXIF rotation, never enlarges.
 * Used by owner uploads and by the image cache. No `server-only`
 * marker so the unit tests can load it; sharp never builds for a browser.
 */

export type EncodedFormat = "avif" | "webp";

export const ENCODERS: Record<EncodedFormat, (img: Sharp) => Sharp> = {
  // effort 4 keeps a 1600 px picture under a second on one core.
  avif: (img) => img.avif({ quality: 50, effort: 4 }),
  webp: (img) => img.webp({ quality: 74 }),
};

export async function encodeImage(
  input: Buffer,
  format: EncodedFormat,
  maxWidth: number,
): Promise<Buffer> {
  const img = sharp(input, { failOn: "error", limitInputPixels: 40_000_000 })
    .rotate()
    .resize({ width: maxWidth, withoutEnlargement: true });
  return ENCODERS[format](img).toBuffer();
}

/** Width and height of a picture, or null when sharp can't read it. */
export async function probeImage(input: Buffer): Promise<{ width: number; height: number } | null> {
  try {
    const meta = await sharp(input).metadata();
    return meta.width && meta.height ? { width: meta.width, height: meta.height } : null;
  } catch {
    return null;
  }
}

/** Pick AVIF when the browser says it takes it. */
export function preferredFormat(accept: string | null): EncodedFormat {
  return accept && /image\/avif/i.test(accept) ? "avif" : "webp";
}
