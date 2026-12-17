// Run with: npm run test:unit   (node --test, native TypeScript)
import test from "node:test";
import assert from "node:assert/strict";
import sharp from "sharp";
import {
  COLOUR_TTL_MS,
  RETRY_TTL_MS,
  contrastRatio,
  fillForSource,
  hueOf,
  isStale,
  sourceColorFromRgba,
  topCoverForArtist,
} from "./artist-palette.ts";
import { smallRgba } from "./image-pixels.ts";
import type { StoredListen } from "./listen-history-core.ts";

async function picture(draw: { r: number; g: number; b: number }, accent?: { r: number; g: number; b: number }) {
  let img = sharp({ create: { width: 300, height: 300, channels: 3, background: draw } });
  if (accent) {
    const patch = await sharp({ create: { width: 120, height: 120, channels: 3, background: accent } }).png().toBuffer();
    img = img.composite([{ input: patch, top: 90, left: 90 }]);
  }
  return img.jpeg().toBuffer();
}

test("a red cover gives a red fill with readable ink", async () => {
  const argb = sourceColorFromRgba(await smallRgba(await picture({ r: 200, g: 30, b: 40 })));
  assert.ok(argb !== null);
  const { bg, ink } = fillForSource(argb!);
  const h = hueOf(bg)!;
  assert.ok(h < 25 || h > 335, `hue ${h}`);
  assert.ok(contrastRatio(bg, ink) >= 4.5);
});

test("a vivid patch on a grey background wins over the grey", async () => {
  const argb = sourceColorFromRgba(
    await smallRgba(await picture({ r: 128, g: 128, b: 128 }, { r: 20, g: 90, b: 220 })),
  );
  assert.ok(argb !== null);
  const h = hueOf(fillForSource(argb!).bg)!;
  assert.ok(h > 190 && h < 250, `hue ${h}`);
});

test("a black-and-white picture has no colour", async () => {
  assert.equal(sourceColorFromRgba(await smallRgba(await picture({ r: 90, g: 90, b: 90 }, { r: 240, g: 240, b: 240 }))), null);
});

test("every fill keeps 4.5:1 with its ink, whatever the hue", () => {
  for (let hue = 0; hue < 360; hue += 15) {
    const [r, g, b] = hslToRgb(hue, 0.9, 0.45);
    const { bg, ink } = fillForSource((0xff << 24) | (r << 16) | (g << 8) | b);
    assert.ok(contrastRatio(bg, ink) >= 4.5, `${hue} ${bg} ${ink}`);
  }
});

function hslToRgb(h: number, s: number, l: number): [number, number, number] {
  const f = (n: number) => {
    const k = (n + h / 30) % 12;
    const a = s * Math.min(l, 1 - l);
    return Math.round(255 * (l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1))));
  };
  return [f(0), f(8), f(4)];
}

const A = "11111111-1111-1111-1111-111111111111";
function listen(rg: string, caa: string | null, artists = [A]): StoredListen {
  return {
    ts: 1, msid: null, track: "t", artist: "a", release: "r", recordingMbid: null, releaseMbid: null,
    releaseGroupMbid: rg, artistMbids: artists, durationMs: null,
    caaReleaseMbid: caa ? `rel-${rg}` : null, caaId: caa,
  };
}

test("top cover = most played album of that artist that has a cover", () => {
  const listens = [listen("g1", "10"), listen("g2", "20"), listen("g2", "20"), listen("g3", null), listen("g3", null), listen("g3", null), listen("g9", "90", ["other"])];
  assert.equal(topCoverForArtist(listens, A), "https://coverartarchive.org/release/rel-g2/20-250.jpg");
  assert.equal(topCoverForArtist(listens, "nobody"), null);
});

test("staleness: a month for a colour, two days after a failure", () => {
  const now = 100 * 86_400_000;
  assert.equal(isStale(undefined, now), true);
  assert.equal(isStale({ bg: "#000000", ink: "#ffffff", src: "cover", at: now - COLOUR_TTL_MS + 1 }, now), false);
  assert.equal(isStale({ bg: null, ink: null, src: null, at: now - RETRY_TTL_MS - 1 }, now), true);
});
