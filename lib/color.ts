/**
 * Small colour toolkit for the theme builder: parse the CSS colours a
 * theme may hold (hex, rgb(), hsl(), oklch()), convert between sRGB and
 * OKLCH, and measure WCAG contrast. Pure, client- and server-safe.
 */

export interface Rgba {
  /** sRGB channels, 0–1 (may fall outside for out-of-gamut OKLCH). */
  r: number;
  g: number;
  b: number;
  /** 0–1 */
  a: number;
}

export interface Oklch {
  l: number;
  c: number;
  h: number;
  a: number;
}

/** What a theme token may contain. Strict on purpose: it ends up in a <style>. */
export const CSS_COLOR_RE =
  /^(#[0-9a-f]{3,4}|#[0-9a-f]{6}|#[0-9a-f]{8}|(?:rgba?|hsla?|oklch)\(\s*[-0-9.%\s,/a-z]{1,60}\))$/i;

export function isCssColor(value: string): boolean {
  return CSS_COLOR_RE.test(value.trim()) && !/[;{}<>]/.test(value);
}

function num(token: string, percentOf = 1): number {
  const t = token.trim();
  if (t.endsWith("%")) return (parseFloat(t) / 100) * percentOf;
  return parseFloat(t);
}

function splitArgs(inner: string): { parts: string[]; alpha?: string } {
  const [main, alpha] = inner.split("/");
  const parts = main.replace(/,/g, " ").trim().split(/\s+/);
  return { parts, alpha: alpha?.trim() };
}

function alphaOf(token: string | undefined): number {
  if (token === undefined) return 1;
  const v = num(token);
  return Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : 1;
}

/** Parse a CSS colour; null for anything this toolkit doesn't understand. */
export function parseColor(input: string): Rgba | null {
  const value = input.trim().toLowerCase();
  if (!isCssColor(value)) return null;
  if (value.startsWith("#")) {
    let hex = value.slice(1);
    if (hex.length <= 4) hex = [...hex].map((ch) => ch + ch).join("");
    const n = (i: number) => parseInt(hex.slice(i, i + 2), 16) / 255;
    return { r: n(0), g: n(2), b: n(4), a: hex.length === 8 ? n(6) : 1 };
  }
  const m = /^([a-z]+)\((.*)\)$/.exec(value);
  if (!m) return null;
  const { parts, alpha } = splitArgs(m[2]);
  const fn = m[1];
  if (fn === "rgb" || fn === "rgba") {
    if (parts.length < 3) return null;
    const [r, g, b] = parts.map((p) => (p.endsWith("%") ? num(p) : num(p) / 255));
    const a = alpha ?? parts[3];
    return finite({ r, g, b, a: alphaOf(a) });
  }
  if (fn === "hsl" || fn === "hsla") {
    if (parts.length < 3) return null;
    const h = parseFloat(parts[0]);
    const s = num(parts[1].endsWith("%") ? parts[1] : `${parts[1]}%`);
    const l = num(parts[2].endsWith("%") ? parts[2] : `${parts[2]}%`);
    const a = alpha ?? parts[3];
    return finite({ ...hslToRgb(h, s, l), a: alphaOf(a) });
  }
  if (fn === "oklch") {
    if (parts.length < 3) return null;
    const l = num(parts[0]);
    const c = num(parts[1], 0.4);
    const h = parts[2] === "none" ? 0 : parseFloat(parts[2]);
    return finite({ ...oklchToRgb({ l, c, h, a: 1 }), a: alphaOf(alpha) });
  }
  return null;
}

function finite(c: Rgba): Rgba | null {
  return [c.r, c.g, c.b, c.a].every(Number.isFinite) ? c : null;
}

function hslToRgb(h: number, s: number, l: number): Omit<Rgba, "a"> {
  const k = (n: number) => (n + h / 30) % 12;
  const a = s * Math.min(l, 1 - l);
  const f = (n: number) => l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
  return { r: f(0), g: f(8), b: f(4) };
}

const toLinear = (v: number) =>
  v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
const fromLinear = (v: number) =>
  v <= 0.0031308 ? v * 12.92 : 1.055 * Math.pow(v, 1 / 2.4) - 0.055;

export function oklchToRgb({ l, c, h }: Oklch): Omit<Rgba, "a"> {
  const hr = (h * Math.PI) / 180;
  const A = c * Math.cos(hr);
  const B = c * Math.sin(hr);
  const l_ = (l + 0.3963377774 * A + 0.2158037573 * B) ** 3;
  const m_ = (l - 0.1055613458 * A - 0.0638541728 * B) ** 3;
  const s_ = (l - 0.0894841775 * A - 1.291485548 * B) ** 3;
  return {
    r: fromLinear(4.0767416621 * l_ - 3.3077115913 * m_ + 0.2309699292 * s_),
    g: fromLinear(-1.2684380046 * l_ + 2.6097574011 * m_ - 0.3413193965 * s_),
    b: fromLinear(-0.0041960863 * l_ - 0.7034186147 * m_ + 1.707614701 * s_),
  };
}

export function rgbToOklch({ r, g, b, a }: Rgba): Oklch {
  const R = toLinear(r);
  const G = toLinear(g);
  const Bl = toLinear(b);
  const l = Math.cbrt(0.4122214708 * R + 0.5363325363 * G + 0.0514459929 * Bl);
  const m = Math.cbrt(0.2119034982 * R + 0.6806995451 * G + 0.1073969566 * Bl);
  const s = Math.cbrt(0.0883024619 * R + 0.2817188376 * G + 0.6299787005 * Bl);
  const L = 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s;
  const A = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
  const B = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
  const c = Math.sqrt(A * A + B * B);
  let h = (Math.atan2(B, A) * 180) / Math.PI;
  if (h < 0) h += 360;
  return { l: L, c: c < 0.0001 ? 0 : c, h: c < 0.0001 ? 0 : h, a };
}

const round = (v: number, digits: number) => {
  const f = 10 ** digits;
  return Math.round(v * f) / f;
};

export function formatOklch({ l, c, h, a }: Oklch): string {
  const body = `${round(l, 4)} ${round(c, 4)} ${round(h, 2)}`;
  return a < 1 ? `oklch(${body} / ${round(a * 100, 0)}%)` : `oklch(${body})`;
}

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));

/** `#rrggbb` (gamut-clipped, alpha dropped), for `<input type="color">`. */
export function toHex(color: Rgba): string {
  const h = (v: number) => Math.round(clamp01(v) * 255).toString(16).padStart(2, "0");
  return `#${h(color.r)}${h(color.g)}${h(color.b)}`;
}

/** Colour over a backdrop (alpha compositing in sRGB, as browsers paint). */
export function over(top: Rgba, backdrop: Rgba): Rgba {
  const a = top.a;
  return {
    r: top.r * a + backdrop.r * (1 - a),
    g: top.g * a + backdrop.g * (1 - a),
    b: top.b * a + backdrop.b * (1 - a),
    a: 1,
  };
}

export function relativeLuminance(c: Rgba): number {
  return (
    0.2126 * toLinear(clamp01(c.r)) +
    0.7152 * toLinear(clamp01(c.g)) +
    0.0722 * toLinear(clamp01(c.b))
  );
}

/** WCAG 2 contrast ratio (1–21). A translucent foreground is laid on the background first. */
export function contrastRatio(fg: Rgba, bg: Rgba): number {
  const solidBg = bg.a < 1 ? over(bg, { r: 1, g: 1, b: 1, a: 1 }) : bg;
  const solidFg = fg.a < 1 ? over(fg, solidBg) : fg;
  const l1 = relativeLuminance(solidFg);
  const l2 = relativeLuminance(solidBg);
  const [hi, lo] = l1 > l2 ? [l1, l2] : [l2, l1];
  return (hi + 0.05) / (lo + 0.05);
}
