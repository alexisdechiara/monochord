/**
 * Turns a picture's pixels into one artist colour, the way Android's
 * Material You picks a wallpaper's colour: quantize (Celebi), rank the
 * colours by chroma and presence (Score), then set the tone so the
 * colour reads on both themes and carries an ink at 4.5:1 or more.
 *
 * Pure and client-safe (no sharp here: `lib/artist-color-server.ts`
 * decodes the image). Unit-tested in `artist-palette.test.ts`.
 */
import { Hct, QuantizerCelebi, Score, argbFromRgb, hexFromArgb } from "@material/material-color-utilities";
import type { StoredListen } from "./listen-history-core.ts";

export { hueDistance, hueOf } from "./hue.ts";

export interface StoredArtistColor {
  /** Fill colour (hex), or null when the picture had no usable colour. */
  bg: string | null;
  /** Text colour on `bg`. */
  ink: string | null;
  /** Which picture it came from. */
  src: "cover" | "photo" | null;
  /** When it was computed (unix ms). */
  at: number;
}

/** Tone of every artist fill: light enough for dark ink, vivid on both themes. */
const TONE = 62;
const MIN_CHROMA = 36;
const MAX_CHROMA = 80;
const INK_DARK = "#0a0a0a";
const INK_LIGHT = "#ffffff";
/** Score's fallback is a sentinel here: getting it back means "no colour". */
const NO_COLOUR = 0xff000000;

/**
 * Most representative colour of an RGBA buffer (4 bytes per pixel), as
 * ARGB, or null when the picture is greyscale or too dull to stand for
 * anyone (Score filters colours under its chroma cutoff).
 */
export function sourceColorFromRgba(rgba: Uint8Array | Buffer): number | null {
  const pixels: number[] = [];
  for (let i = 0; i + 3 < rgba.length; i += 4) {
    if (rgba[i + 3] < 255) continue; // transparent edges say nothing
    pixels.push(argbFromRgb(rgba[i], rgba[i + 1], rgba[i + 2]));
  }
  if (pixels.length === 0) return null;
  const counts = QuantizerCelebi.quantize(pixels, 128);
  const [best] = Score.score(counts, { desired: 1, fallbackColorARGB: NO_COLOUR, filter: true });
  return best === undefined || best === NO_COLOUR ? null : best;
}

/** Fill + ink for a source colour: its hue, a lively chroma, a fixed tone. */
export function fillForSource(argb: number): { bg: string; ink: string } {
  const src = Hct.fromInt(argb);
  const chroma = Math.min(MAX_CHROMA, Math.max(MIN_CHROMA, src.chroma));
  const bg = hexFromArgb(Hct.from(src.hue, chroma, TONE).toInt());
  return { bg, ink: bestInk(bg) };
}

/** The ink (near-black or white) with the higher contrast on `bg`. */
export function bestInk(bg: string): string {
  return contrastRatio(bg, INK_DARK) >= contrastRatio(bg, INK_LIGHT) ? INK_DARK : INK_LIGHT;
}

export function contrastRatio(a: string, b: string): number {
  const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
}

function luminance(hex: string): number {
  const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
  const [r, g, b] = c.map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/**
 * Cover of the artist's most played album in the owner's history (the
 * picture people tie to that artist), as a Cover Art Archive thumbnail
 * URL, or null when none of their listens carries a cover.
 */
export function topCoverForArtist(listens: readonly StoredListen[], artistMbid: string): string | null {
  const counts = new Map<string, { n: number; release: string; caaId: string }>();
  for (const l of listens) {
    if (!l.caaReleaseMbid || !l.caaId || !l.artistMbids.includes(artistMbid)) continue;
    const key = l.releaseGroupMbid ?? l.caaReleaseMbid;
    const row = counts.get(key);
    if (row) row.n++;
    else counts.set(key, { n: 1, release: l.caaReleaseMbid, caaId: l.caaId });
  }
  let best: { n: number; release: string; caaId: string } | null = null;
  for (const row of counts.values()) if (!best || row.n > best.n) best = row;
  return best
    ? `https://coverartarchive.org/release/${best.release}/${encodeURIComponent(best.caaId)}-250.jpg`
    : null;
}

/** A stored colour is redone after this long (the top album may change). */
export const COLOUR_TTL_MS = 30 * 86_400_000;
/** A failed attempt (network, no picture yet) is retried sooner. */
export const RETRY_TTL_MS = 2 * 86_400_000;

export function isStale(c: StoredArtistColor | undefined, nowMs: number): boolean {
  if (!c) return true;
  const ttl = c.src === null ? RETRY_TTL_MS : COLOUR_TTL_MS;
  return nowMs - c.at > ttl;
}
