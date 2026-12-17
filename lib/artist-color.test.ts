// Run with: npm run test:unit   (node --test, native TypeScript)
import test from "node:test";
import assert from "node:assert/strict";
import { ARTIST_PALETTE, artistColor, artistInitial, distinctArtistColors } from "./artist-color.ts";

function luminance(hex: string): number {
  const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
  const [r, g, b] = c.map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
const contrast = (a: string, b: string) => {
  const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
};

test("same artist, same colour; MBID wins over name", () => {
  assert.deepEqual(artistColor({ name: "Pomme" }), artistColor({ name: "  pomme " }));
  const id = "0b8e0b19-0b6c-4b4a-9d5c-6b1b2c7f6e2a";
  assert.deepEqual(artistColor({ mbid: id, name: "x" }), artistColor({ mbid: id, name: "y" }));
});

test("every ink meets 4.5:1 on its fill", () => {
  for (const c of ARTIST_PALETTE) assert.ok(contrast(c.bg, c.ink) >= 4.5, c.bg);
});

test("initial", () => {
  assert.equal(artistInitial("ysé"), "Y");
  assert.equal(artistInitial(""), "?");
});

test("a list gets distinct colours while the palette lasts", () => {
  const rows = Array.from({ length: ARTIST_PALETTE.length }, (_, i) => ({ name: `artist ${i}` }));
  const colors = distinctArtistColors(rows);
  assert.equal(new Set(colors.map((c) => c.bg)).size, ARTIST_PALETTE.length);
  // The first row keeps its own colour.
  assert.deepEqual(colors[0], artistColor(rows[0]));
});
