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

test("an artist's own colour wins over the palette, and stays distinct in a list", async () => {
  const { setArtistColorTable, artistColorScript } = await import("./artist-color.ts");
  const red1 = "aaaaaaaa-0000-0000-0000-000000000001";
  const red2 = "aaaaaaaa-0000-0000-0000-000000000002";
  const blue = "aaaaaaaa-0000-0000-0000-000000000003";
  setArtistColorTable([
    [red1, "#E04040", "#0a0a0a"],
    [red2, "#e04a3a", "#0a0a0a"],
    [blue, "#4060e0", "#ffffff"],
  ]);
  try {
    assert.deepEqual(artistColor({ mbid: red1.toUpperCase(), name: "x" }), { bg: "#e04040", ink: "#0a0a0a" });
    const list = distinctArtistColors([
      { mbid: red1, name: "r1" },
      { mbid: red2, name: "r2" },
      { mbid: blue, name: "b" },
    ]);
    assert.equal(list[0].bg, "#e04040");
    assert.notEqual(list[1].bg, "#e04a3a"); // too close to red1: falls back to the palette
    assert.ok(ARTIST_PALETTE.includes(list[1]));
    assert.equal(list[2].bg, "#4060e0");
    // The browser script only carries MBIDs and hex colours.
    const script = artistColorScript([[red1, "#e04040", "#0a0a0a"], ["</script>", "#e04040", "#0a0a0a"], [blue, "red", "#fff"]]);
    assert.ok(script.includes(red1));
    assert.ok(!script.includes("</script>"));
    assert.ok(!script.includes(blue));
  } finally {
    setArtistColorTable([]);
  }
});
