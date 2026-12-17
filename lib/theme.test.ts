import { test } from "node:test";
import assert from "node:assert/strict";

import { contrastRatio, formatOklch, isCssColor, parseColor, rgbToOklch, toHex } from "./color.ts";
import {
  DEFAULT_THEME,
  THEME_PRESETS,
  completeTheme,
  contrastIssues,
  deriveTheme,
  exportTheme,
  exportThemeCss,
  importTheme,
  themeCss,
} from "./theme.ts";

test("parses hex, rgb, hsl and oklch colours", () => {
  assert.deepEqual(parseColor("#fff"), { r: 1, g: 1, b: 1, a: 1 });
  assert.equal(toHex(parseColor("rgb(255 0 0)")!), "#ff0000");
  assert.equal(toHex(parseColor("hsl(120 100% 50%)")!), "#00ff00");
  assert.equal(toHex(parseColor("oklch(1 0 0)")!), "#ffffff");
  assert.equal(parseColor("oklch(1 0 0 / 10%)")!.a, 0.1);
  assert.equal(parseColor("banana"), null);
});

test("hex survives a trip through OKLCH", () => {
  for (const hex of ["#774be9", "#10b981", "#171717", "#f59e0b"]) {
    const back = parseColor(formatOklch(rgbToOklch(parseColor(hex)!)))!;
    assert.equal(toHex(back), hex);
  }
});

test("contrast ratio follows WCAG", () => {
  const ratio = contrastRatio(parseColor("#000")!, parseColor("#fff")!);
  assert.equal(Math.round(ratio), 21);
  assert.equal(contrastRatio(parseColor("#777")!, parseColor("#777")!), 1);
});

test("only plain colours can go in a <style>", () => {
  assert.ok(isCssColor("oklch(0.5 0.1 200)"));
  assert.ok(isCssColor("#abcdef"));
  assert.equal(isCssColor("red;}body{display:none"), false);
  assert.equal(isCssColor("url(https://x)"), false);
  assert.equal(isCssColor("oklch(1 0 0);}</style><script>"), false);
  assert.equal(completeTheme({ light: { primary: "x;}" } }), null);
});

test("every preset keeps text readable in both modes", () => {
  for (const { id, theme } of THEME_PRESETS) {
    if (id === "monochord") continue;
    assert.deepEqual(contrastIssues(theme), [], id);
  }
});

test("derived themes stay readable with pale, dark or grey accents", () => {
  for (const accent of ["#ffff00", "#000000", "#888888", "#00ffff", "#4b0082"]) {
    for (const neutral of ["neutral", "warm", "cool"] as const) {
      const theme = deriveTheme({ accent, neutral }, { name: "t", radius: 0.5, font: "inter" });
      assert.deepEqual(contrastIssues(theme), [], `${accent} ${neutral}`);
    }
  }
});

test("theme CSS overrides both modes and the font", () => {
  const css = themeCss(THEME_PRESETS[2].theme);
  assert.match(css, /^html:root,html \.embed-theme-light\{--background:/);
  assert.match(css, /html\.dark,html \.embed-theme-dark\{/);
  assert.match(css, /--font-sans:var\(--font-inter\)/);
  assert.doesNotMatch(css, /[<>]/);
});

test("a JSON export imports back unchanged", () => {
  const theme = THEME_PRESETS[3].theme;
  const result = importTheme(exportTheme(theme));
  assert.ok("theme" in result);
  assert.deepEqual(result.theme.light, theme.light);
  assert.deepEqual(result.theme.dark, theme.dark);
  assert.equal(result.theme.font, theme.font);
});

test("imports a shadcn CSS block, old HSL triplets included", () => {
  const css = `
    :root {
      --background: 0 0% 100%;
      --primary: oklch(0.5 0.2 260);
      --radius: 0.5rem;
      --sidebar: 1 2% 3%;
    }
    .dark { --background: #0b0b0b; --unknown: red; }`;
  const result = importTheme(css);
  assert.ok("theme" in result);
  assert.equal(result.theme.light.background, "hsl(0 0% 100%)");
  assert.equal(result.theme.light.primary, "oklch(0.5 0.2 260)");
  assert.equal(result.theme.dark.background, "#0b0b0b");
  assert.equal(result.theme.radius, 0.5);
  // Untouched tokens fall back to Monochord's.
  assert.equal(result.theme.light.border, DEFAULT_THEME.light.border);
  assert.ok("theme" in importTheme(exportThemeCss(theme())));
});

test("bad imports are refused with a reason", () => {
  assert.deepEqual(importTheme(""), { error: "empty" });
  assert.deepEqual(importTheme("{nope"), { error: "invalid" });
  assert.deepEqual(importTheme("body { color: red }"), { error: "noTokens" });
});

function theme() {
  return THEME_PRESETS[1].theme;
}

test("the default primary is the logo violet, and its swatch is the one shown as picked", async () => {
  const { ACCENT_SWATCHES, MONOCHORD_ACCENT, accentOfPrimary, accentPreview, sameColor, DEFAULT_THEME, contrastIssues, deriveTheme } =
    await import("./theme.ts");
  assert.ok(sameColor(accentPreview(MONOCHORD_ACCENT).light, DEFAULT_THEME.light.primary));
  assert.ok(sameColor(accentPreview(MONOCHORD_ACCENT).dark, DEFAULT_THEME.dark.primary));
  assert.equal(accentOfPrimary(DEFAULT_THEME.light.primary), MONOCHORD_ACCENT);
  assert.deepEqual(contrastIssues(DEFAULT_THEME), []);
  for (const c of ACCENT_SWATCHES) {
    const p = accentPreview(c);
    assert.notEqual(p.light, p.dark, c);
    assert.deepEqual(contrastIssues(deriveTheme({ accent: c, neutral: "neutral" }, DEFAULT_THEME)), [], c);
  }
});
