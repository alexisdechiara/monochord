import sharp from "sharp";

/**
 * A picture shrunk to `size`×`size` RGBA pixels, enough to find its
 * colours. No `server-only` marker so the unit tests can load it; sharp
 * never builds for a browser.
 */
export async function smallRgba(input: Buffer, size = 112): Promise<Buffer> {
  return sharp(input, { failOn: "error", limitInputPixels: 40_000_000 })
    .rotate()
    .resize(size, size, { fit: "cover" })
    .ensureAlpha()
    .raw()
    .toBuffer();
}
