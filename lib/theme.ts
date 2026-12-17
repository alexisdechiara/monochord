/**
 * Themes: a theme is a set of shadcn colour tokens for light and dark
 * mode, plus a corner radius and a font. The owner picks a preset,
 * derives one from an accent colour (simple editor) or edits every
 * token (advanced editor), and imports / exports it as JSON or as the
 * CSS block shadcn's theme generators produce.
 *
 * Pure and client-safe: the editor and the root layout both use it.
 */
import { z } from "zod";

import {
  contrastRatio,
  formatOklch,
  isCssColor,
  parseColor,
  rgbToOklch,
  toHex,
  type Oklch,
} from "./color.ts";

export const THEME_TOKENS = [
  "background",
  "foreground",
  "card",
  "card-foreground",
  "popover",
  "popover-foreground",
  "primary",
  "primary-foreground",
  "secondary",
  "secondary-foreground",
  "muted",
  "muted-foreground",
  "accent",
  "accent-foreground",
  "destructive",
  "border",
  "input",
  "ring",
  "chart-1",
  "chart-2",
  "chart-3",
  "chart-4",
  "chart-5",
] as const;
export type ThemeToken = (typeof THEME_TOKENS)[number];
export type TokenSet = Record<ThemeToken, string>;

/** Fonts bundled with the app (self-hosted by next/font, loaded only when used). */
export const THEME_FONTS = [
  "geist",
  "inter",
  "ibm-plex-sans",
  "dm-sans",
  "space-grotesk",
  "source-serif",
] as const;
export type ThemeFont = (typeof THEME_FONTS)[number];

/** CSS variable each font is exposed under by the root layout. */
export const FONT_VARIABLES: Record<ThemeFont, string> = {
  geist: "--font-geist",
  inter: "--font-inter",
  "ibm-plex-sans": "--font-ibm-plex-sans",
  "dm-sans": "--font-dm-sans",
  "space-grotesk": "--font-space-grotesk",
  "source-serif": "--font-source-serif",
};

export const NEUTRALS = ["neutral", "warm", "cool"] as const;
export type Neutral = (typeof NEUTRALS)[number];

export const RADIUS_MIN = 0;
export const RADIUS_MAX = 1.25;

const colorSchema = z
  .string()
  .max(80)
  .refine((v) => isCssColor(v), "not a colour");

const tokenSetSchema = z
  .object(
    Object.fromEntries(THEME_TOKENS.map((t) => [t, colorSchema.optional()])) as Record<
      ThemeToken,
      z.ZodOptional<typeof colorSchema>
    >,
  )
  .strip();

export const simpleSourceSchema = z.object({
  accent: colorSchema,
  neutral: z.enum(NEUTRALS),
});
export type SimpleSource = z.infer<typeof simpleSourceSchema>;

export const themeSchema = z.object({
  version: z.literal(1).default(1),
  name: z.string().trim().min(1).max(60).default("Custom"),
  radius: z.number().min(RADIUS_MIN).max(RADIUS_MAX).default(0.625),
  font: z.enum(THEME_FONTS).default("geist"),
  light: tokenSetSchema.default({}),
  dark: tokenSetSchema.default({}),
  /** Set when the theme came from the simple editor, so it reopens there. */
  simple: simpleSourceSchema.optional(),
  /** Preset id, when the theme is an unmodified preset. */
  preset: z.string().max(40).optional(),
});
export type ThemeInput = z.input<typeof themeSchema>;
export type Theme = Omit<z.output<typeof themeSchema>, "light" | "dark"> & {
  light: TokenSet;
  dark: TokenSet;
};

/** The look Monochord ships with (mirrors app/globals.css). */
export const DEFAULT_LIGHT: TokenSet = {
  background: "oklch(1 0 0)",
  foreground: "oklch(0.145 0 0)",
  card: "oklch(1 0 0)",
  "card-foreground": "oklch(0.145 0 0)",
  popover: "oklch(1 0 0)",
  "popover-foreground": "oklch(0.145 0 0)",
  primary: "oklch(0.5659 0.1885 292.5)",
  "primary-foreground": "oklch(0.985 0 0)",
  secondary: "oklch(0.97 0 0)",
  "secondary-foreground": "oklch(0.205 0 0)",
  muted: "oklch(0.97 0 0)",
  "muted-foreground": "oklch(0.5 0 0)",
  accent: "oklch(0.97 0 0)",
  "accent-foreground": "oklch(0.205 0 0)",
  destructive: "oklch(0.577 0.245 27.325)",
  border: "oklch(0.922 0 0)",
  input: "oklch(0.922 0 0)",
  ring: "oklch(0.72 0.132 292.5)",
  "chart-1": "#7c3aed",
  "chart-2": "#10b981",
  "chart-3": "#f59e0b",
  "chart-4": "#3b82f6",
  "chart-5": "#ec4899",
};

export const DEFAULT_DARK: TokenSet = {
  ...DEFAULT_LIGHT,
  background: "oklch(0.145 0 0)",
  foreground: "oklch(0.985 0 0)",
  card: "oklch(0.205 0 0)",
  "card-foreground": "oklch(0.985 0 0)",
  popover: "oklch(0.205 0 0)",
  "popover-foreground": "oklch(0.985 0 0)",
  primary: "oklch(0.7 0.1885 292.5)",
  "primary-foreground": "oklch(0.18 0 0)",
  secondary: "oklch(0.269 0 0)",
  "secondary-foreground": "oklch(0.985 0 0)",
  muted: "oklch(0.269 0 0)",
  "muted-foreground": "oklch(0.708 0 0)",
  accent: "oklch(0.269 0 0)",
  "accent-foreground": "oklch(0.985 0 0)",
  destructive: "oklch(0.704 0.191 22.216)",
  border: "oklch(1 0 0 / 10%)",
  input: "oklch(1 0 0 / 15%)",
  ring: "oklch(0.55 0.132 292.5)",
};

export const DEFAULT_THEME: Theme = {
  version: 1,
  name: "Monochord",
  radius: 0.625,
  font: "geist",
  light: DEFAULT_LIGHT,
  dark: DEFAULT_DARK,
  preset: "monochord",
};

/** Fill the tokens a theme leaves out with Monochord's own. */
export function completeTheme(input: unknown): Theme | null {
  const parsed = themeSchema.safeParse(input);
  if (!parsed.success) return null;
  const t = parsed.data;
  return {
    ...t,
    light: { ...DEFAULT_LIGHT, ...stripUndefined(t.light) },
    dark: { ...DEFAULT_DARK, ...stripUndefined(t.dark) },
  };
}

function stripUndefined<T extends Record<string, unknown>>(o: T): Partial<T> {
  return Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as Partial<T>;
}

// ---------------------------------------------------------------------------
// Simple editor: a full theme from one accent colour and a neutral tone.

const NEUTRAL_TINT: Record<Neutral, { c: number; h: number }> = {
  neutral: { c: 0, h: 0 },
  warm: { c: 0.012, h: 70 },
  cool: { c: 0.014, h: 255 },
};

const ok = (l: number, c: number, h: number, a = 1) => formatOklch({ l, c, h, a });

const WHITE = { r: 1, g: 1, b: 1, a: 1 };

/** Lightest (dark = false) or darkest step of `base` that reaches `min` contrast against `against`. */
function fitLightness(
  base: Oklch,
  against: string,
  min: number,
  direction: "darker" | "lighter",
): Oklch {
  const bg = parseColor(against) ?? WHITE;
  let { l } = base;
  for (let i = 0; i < 60; i++) {
    const c = parseColor(formatOklch({ ...base, l }));
    if (c && contrastRatio(c, bg) >= min) break;
    l = direction === "darker" ? l - 0.01 : l + 0.01;
    if (l <= 0.05 || l >= 0.98) break;
  }
  return { ...base, l };
}

/** Text colour (near white or near black) that reads best on `background`. */
function onColor(background: string, tint: { c: number; h: number }): string {
  const bg = parseColor(background) ?? WHITE;
  const light = ok(0.985, tint.c / 2, tint.h);
  const dark = ok(0.18, tint.c, tint.h);
  return contrastRatio(parseColor(light)!, bg) >= contrastRatio(parseColor(dark)!, bg)
    ? light
    : dark;
}

export function deriveTheme(source: SimpleSource, base: Pick<Theme, "name" | "radius" | "font">): Theme {
  const accentRgb = parseColor(source.accent) ?? parseColor("#171717")!;
  const accent = rgbToOklch(accentRgb);
  const n = NEUTRAL_TINT[source.neutral];
  const nt = (l: number) => ok(l, n.c, n.h);

  const lightBg = nt(source.neutral === "neutral" ? 1 : 0.99);
  // Dark enough for near-white text on it (and so for the page too).
  const lightPrimary = fitLightness({ ...accent, a: 1 }, ok(0.985, n.c / 2, n.h), 4.6, "darker");
  const lightPrimaryStr = formatOklch(lightPrimary);
  const lightMuted = nt(0.965);
  const light: TokenSet = {
    background: lightBg,
    foreground: nt(0.145),
    card: lightBg,
    "card-foreground": nt(0.145),
    popover: lightBg,
    "popover-foreground": nt(0.145),
    primary: lightPrimaryStr,
    "primary-foreground": onColor(lightPrimaryStr, n),
    secondary: nt(0.965),
    "secondary-foreground": nt(0.205),
    muted: lightMuted,
    "muted-foreground": formatOklch(
      fitLightness({ l: 0.52, c: n.c * 2, h: n.h, a: 1 }, lightMuted, 4.6, "darker"),
    ),
    accent: ok(0.955, Math.min(accent.c, 0.03), accent.h),
    "accent-foreground": nt(0.205),
    destructive: "oklch(0.577 0.245 27.325)",
    border: nt(0.915),
    input: nt(0.915),
    ring: ok(Math.min(0.72, accent.l + 0.15), accent.c * 0.7, accent.h),
    "chart-1": formatOklch({ ...accent, a: 1 }),
    "chart-2": DEFAULT_LIGHT["chart-2"],
    "chart-3": DEFAULT_LIGHT["chart-3"],
    "chart-4": DEFAULT_LIGHT["chart-4"],
    "chart-5": DEFAULT_LIGHT["chart-5"],
  };

  const darkBg = nt(0.145);
  const darkPrimary = fitLightness(
    { ...accent, l: Math.max(accent.l, 0.7), a: 1 },
    darkBg,
    4.6,
    "lighter",
  );
  const darkPrimaryStr = formatOklch(darkPrimary);
  const darkMuted = nt(0.269);
  const dark: TokenSet = {
    ...light,
    background: darkBg,
    foreground: nt(0.985),
    card: nt(0.205),
    "card-foreground": nt(0.985),
    popover: nt(0.205),
    "popover-foreground": nt(0.985),
    primary: darkPrimaryStr,
    "primary-foreground": onColor(darkPrimaryStr, n),
    secondary: darkMuted,
    "secondary-foreground": nt(0.985),
    muted: darkMuted,
    "muted-foreground": formatOklch(
      fitLightness({ l: 0.7, c: n.c * 2, h: n.h, a: 1 }, darkMuted, 4.6, "lighter"),
    ),
    accent: ok(0.3, Math.min(accent.c, 0.05), accent.h),
    "accent-foreground": nt(0.985),
    destructive: "oklch(0.704 0.191 22.216)",
    border: "oklch(1 0 0 / 10%)",
    input: "oklch(1 0 0 / 15%)",
    ring: ok(0.55, accent.c * 0.7, accent.h),
    "chart-1": formatOklch({ ...accent, l: Math.max(accent.l, 0.62), a: 1 }),
  };

  return { version: 1, name: base.name, radius: base.radius, font: base.font, light, dark, simple: source };
}

// ---------------------------------------------------------------------------
// Primary colour picker (Material-style swatches)

/** The violet of the Monochord logo: the default primary colour. */
export const MONOCHORD_ACCENT = "#9d7bff";

/** Swatches offered by the primary colour picker, the logo's violet first. */
export const ACCENT_SWATCHES = [
  MONOCHORD_ACCENT,
  "#5b6cff",
  "#1d8fe1",
  "#0f9d9a",
  "#2f8f5b",
  "#7cb342",
  "#e0a100",
  "#f2711c",
  "#e5484d",
  "#d4307a",
  "#a64fc9",
  "#64748b",
] as const;

/**
 * The primary each mode would get from `accent`: what a swatch shows,
 * light half over dark half.
 */
export function accentPreview(accent: string): { light: string; dark: string } {
  const t = deriveTheme({ accent, neutral: "neutral" }, { name: "", radius: 0, font: "geist" });
  return { light: t.light.primary, dark: t.dark.primary };
}

/** Same colour, compared as sRGB hex (case and format insensitive). */
export function sameColor(a: string, b: string): boolean {
  const x = parseColor(a);
  const y = parseColor(b);
  return !!x && !!y && toHex(x) === toHex(y);
}

/**
 * The accent a light-mode primary came from: the swatch whose derived primary matches it
 * (so the default theme shows the Monochord violet as picked), else the primary itself.
 */
export function accentOfPrimary(lightPrimary: string): string {
  const swatch = ACCENT_SWATCHES.find((c) => sameColor(accentPreview(c).light, lightPrimary));
  if (swatch) return swatch;
  const parsed = parseColor(lightPrimary);
  return parsed ? toHex(parsed) : MONOCHORD_ACCENT;
}

// ---------------------------------------------------------------------------
// Presets

export interface ThemePreset {
  id: string;
  theme: Theme;
}

function preset(
  id: string,
  name: string,
  source: SimpleSource,
  radius: number,
  font: ThemeFont,
): ThemePreset {
  return { id, theme: { ...deriveTheme(source, { name, radius, font }), preset: id } };
}

export const THEME_PRESETS: ThemePreset[] = [
  { id: "monochord", theme: DEFAULT_THEME },
  preset("violet", "Violet", { accent: "#774be9", neutral: "neutral" }, 0.625, "geist"),
  preset("ocean", "Océan", { accent: "#1d6fd8", neutral: "cool" }, 0.75, "inter"),
  preset("forest", "Forêt", { accent: "#2f8f5b", neutral: "warm" }, 0.5, "dm-sans"),
  preset("vinyl", "Vinyle", { accent: "#c2551b", neutral: "warm" }, 0.375, "source-serif"),
  preset("rose", "Rose", { accent: "#d4307a", neutral: "neutral" }, 1, "space-grotesk"),
  preset("slate", "Ardoise", { accent: "#334155", neutral: "cool" }, 0.25, "ibm-plex-sans"),
];

// ---------------------------------------------------------------------------
// Contrast checks

export interface ContrastPair {
  fg: ThemeToken;
  bg: ThemeToken;
  min: number;
}

/** Text / background pairs every theme must keep readable. */
export const CONTRAST_PAIRS: ContrastPair[] = [
  { fg: "foreground", bg: "background", min: 4.5 },
  { fg: "muted-foreground", bg: "background", min: 4.5 },
  { fg: "muted-foreground", bg: "muted", min: 4.5 },
  { fg: "card-foreground", bg: "card", min: 4.5 },
  { fg: "popover-foreground", bg: "popover", min: 4.5 },
  { fg: "primary-foreground", bg: "primary", min: 4.5 },
  { fg: "secondary-foreground", bg: "secondary", min: 4.5 },
  { fg: "accent-foreground", bg: "accent", min: 4.5 },
  { fg: "primary", bg: "background", min: 3 },
  { fg: "destructive", bg: "background", min: 3 },
];

export interface ContrastIssue extends ContrastPair {
  mode: "light" | "dark";
  /** null when one of the colours couldn't be read. */
  ratio: number | null;
}

export function contrastIssues(theme: Theme): ContrastIssue[] {
  const issues: ContrastIssue[] = [];
  for (const mode of ["light", "dark"] as const) {
    const set = theme[mode];
    const page = parseColor(set.background);
    for (const pair of CONTRAST_PAIRS) {
      const fg = parseColor(set[pair.fg]);
      let bg = parseColor(set[pair.bg]);
      if (bg && bg.a < 1 && page) bg = { ...bg, ...overSolid(bg, page) };
      if (!fg || !bg) {
        issues.push({ ...pair, mode, ratio: null });
        continue;
      }
      const ratio = contrastRatio(fg, bg);
      if (ratio < pair.min) issues.push({ ...pair, mode, ratio: Math.round(ratio * 100) / 100 });
    }
  }
  return issues;
}

function overSolid(top: { r: number; g: number; b: number; a: number }, back: { r: number; g: number; b: number }) {
  return {
    r: top.r * top.a + back.r * (1 - top.a),
    g: top.g * top.a + back.g * (1 - top.a),
    b: top.b * top.a + back.b * (1 - top.a),
    a: 1,
  };
}

// ---------------------------------------------------------------------------
// CSS output

function declarations(set: TokenSet): string {
  return THEME_TOKENS.filter((t) => isCssColor(set[t]))
    .map((t) => `--${t}:${set[t].trim()};`)
    .join("");
}

/**
 * The `<style>` body that applies a theme. Selectors are one step more
 * specific than app/globals.css (`html:root`, `html.dark`) so the order
 * of the stylesheets doesn't matter; embed widgets, which force a mode
 * with `.embed-theme-*`, get the same colours.
 */
export function themeCss(theme: Theme): string {
  const font = FONT_VARIABLES[theme.font] ?? FONT_VARIABLES.geist;
  const radius = Math.min(RADIUS_MAX, Math.max(RADIUS_MIN, theme.radius));
  return (
    `html:root,html .embed-theme-light{${declarations(theme.light)}--radius:${radius}rem;--font-sans:var(${font});}` +
    `html.dark,html .embed-theme-dark{${declarations(theme.dark)}}`
  );
}

/** Inline style for a preview box (variables only, no selectors). */
export function themeStyle(theme: Theme, mode: "light" | "dark"): Record<string, string> {
  const set = theme[mode];
  const style: Record<string, string> = {};
  for (const t of THEME_TOKENS) if (isCssColor(set[t])) style[`--${t}`] = set[t];
  style["--radius"] = `${theme.radius}rem`;
  style["--font-sans"] = `var(${FONT_VARIABLES[theme.font]})`;
  return style;
}

// ---------------------------------------------------------------------------
// Import / export

export function exportTheme(theme: Theme): string {
  const { version, name, radius, font, light, dark, simple } = theme;
  return JSON.stringify({ version, name, radius, font, simple, light, dark }, null, 2);
}

/** The theme as a shadcn-style CSS block (`:root { … } .dark { … }`). */
export function exportThemeCss(theme: Theme): string {
  const block = (sel: string, set: TokenSet, extra = "") =>
    `${sel} {\n${THEME_TOKENS.map((t) => `  --${t}: ${set[t]};`).join("\n")}${extra}\n}`;
  return `${block(":root", theme.light, `\n  --radius: ${theme.radius}rem;`)}\n\n${block(".dark", theme.dark)}\n`;
}

export type ImportError = "empty" | "invalid" | "noTokens";

/**
 * Read a theme pasted or uploaded by the owner: Monochord's JSON export,
 * or a CSS block from shadcn / tweakcn (`:root { --primary: … }` and
 * `.dark { … }`). Unknown variables are ignored; colours are checked.
 */
export function importTheme(text: string): { theme: Theme } | { error: ImportError } {
  const src = text.trim();
  if (!src) return { error: "empty" };
  if (src.startsWith("{")) {
    let json: unknown;
    try {
      json = JSON.parse(src);
    } catch {
      return { error: "invalid" };
    }
    const theme = completeTheme(json);
    return theme ? { theme: { ...theme, preset: undefined } } : { error: "invalid" };
  }
  const light = readCssBlock(src, /(?:^|[\s,}])(?::root|html)\s*\{([^}]*)\}/);
  const dark = readCssBlock(src, /\.dark\s*\{([^}]*)\}/);
  if (!light.count && !dark.count) return { error: "noTokens" };
  const radiusMatch = /--radius\s*:\s*([0-9.]+)rem/.exec(src);
  const radius = radiusMatch ? parseFloat(radiusMatch[1]) : DEFAULT_THEME.radius;
  const theme = completeTheme({
    name: "Import",
    radius: Math.min(RADIUS_MAX, Math.max(RADIUS_MIN, radius)),
    light: light.tokens,
    dark: dark.tokens,
  });
  return theme ? { theme } : { error: "invalid" };
}

function readCssBlock(src: string, re: RegExp): { tokens: Partial<TokenSet>; count: number } {
  const m = re.exec(src);
  const tokens: Partial<TokenSet> = {};
  let count = 0;
  if (!m) return { tokens, count };
  const body = m[1];
  for (const decl of body.split(";")) {
    const dm = /^\s*--([a-z0-9-]+)\s*:\s*(.+?)\s*$/i.exec(decl);
    if (!dm) continue;
    const name = dm[1] as ThemeToken;
    if (!(THEME_TOKENS as readonly string[]).includes(name)) continue;
    let value = dm[2];
    // shadcn v3 exports bare HSL triplets ("222 47% 11%").
    if (/^[0-9.]+\s+[0-9.]+%\s+[0-9.]+%$/.test(value)) value = `hsl(${value})`;
    if (!isCssColor(value)) continue;
    tokens[name] = value;
    count++;
  }
  return { tokens, count };
}
