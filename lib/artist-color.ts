/**
 * One colour per artist, used everywhere an artist gets a colour
 * (avatar fallbacks, bars, treemap, race). Client-safe.
 *
 * The colour is the artist's own when one was computed from their
 * picture (`lib/artist-color-server.ts`, Material You on the cover of
 * the owner's most played album, then the photo) and is in the shared
 * table below; otherwise a stable hash of the MBID (or name) picks a
 * slot in a fixed palette. Either way it never depends on rank. Ink is
 * always at least 4.5:1 on its fill.
 */
import { hueDistance, hueOf } from "./hue.ts";
export interface ArtistColor {
  /** Fill colour (hex). */
  bg: string;
  /** Text colour on `bg`. */
  ink: string;
}

const INK_DARK = "#0a0a0a";

export const ARTIST_PALETTE: readonly ArtistColor[] = [
  { bg: "#7c3aed", ink: "#ffffff" }, // violet
  { bg: "#10b981", ink: INK_DARK }, // emerald
  { bg: "#f59e0b", ink: INK_DARK }, // amber
  { bg: "#3b82f6", ink: INK_DARK }, // blue
  { bg: "#ec4899", ink: INK_DARK }, // pink
  { bg: "#06b6d4", ink: INK_DARK }, // cyan
  { bg: "#f97316", ink: INK_DARK }, // orange
  { bg: "#14b8a6", ink: INK_DARK }, // teal
  { bg: "#ef4444", ink: INK_DARK }, // red
];

/** FNV-1a, 32 bits. */
function hash(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/**
 * Computed colours by lower-case MBID. Kept on `globalThis` so every
 * bundle of one process (server components, SSR, route handlers, the
 * background job) and the browser read the same table; the server
 * fills it from the database, the browser from the root layout.
 */
const TABLE_KEY = Symbol.for("monochord.artist-colors");
type Table = Map<string, ArtistColor>;
const g = globalThis as unknown as { [TABLE_KEY]?: Table };

function table(): Table {
  return (g[TABLE_KEY] ??= new Map());
}

/** Replace the computed colours ([mbid, bg, ink] rows). */
export function setArtistColorTable(rows: readonly (readonly [string, string, string])[]): void {
  const next: Table = new Map();
  for (const [mbid, bg, ink] of rows) next.set(mbid.toLowerCase(), { bg: bg.toLowerCase(), ink: ink.toLowerCase() });
  g[TABLE_KEY] = next;
}

/** The computed colours as [mbid, bg, ink] rows (to ship to the browser). */
export function artistColorRows(): [string, string, string][] {
  return [...table()].map(([mbid, c]) => [mbid, c.bg, c.ink]);
}

const MBID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const HEX_RE = /^#[0-9a-f]{6}$/;

/**
 * An inline script that fills the browser's table before React starts,
 * so the first paint and hydration use the same colours as the server.
 * Only MBIDs and hex colours get in: anything else is dropped.
 */
export function artistColorScript(rows: readonly (readonly [string, string, string])[]): string {
  const safe = rows
    .map(([m, bg, ink]) => [m.toLowerCase(), bg.toLowerCase(), ink.toLowerCase()] as const)
    .filter(([m, bg, ink]) => MBID_RE.test(m) && HEX_RE.test(bg) && HEX_RE.test(ink));
  return `globalThis[Symbol.for("monochord.artist-colors")]=new Map(${JSON.stringify(safe)}.map(function(r){return [r[0],{bg:r[1],ink:r[2]}]}));`;
}

/** The artist's computed colour, if any. */
export function ownArtistColor(mbid?: string | null): ArtistColor | null {
  return mbid ? (table().get(mbid.toLowerCase()) ?? null) : null;
}

function hashedSlot(mbid: string | null | undefined, name: string): number {
  const key = mbid ? mbid.toLowerCase() : name.trim().toLowerCase();
  return hash(key) % ARTIST_PALETTE.length;
}

export function artistColor({ mbid, name }: { mbid?: string | null; name: string }): ArtistColor {
  return ownArtistColor(mbid) ?? ARTIST_PALETTE[hashedSlot(mbid, name)];
}

/** First letter for a fallback tile ("The Cure" → "T"). */
export function artistInitial(name: string): string {
  const ch = [...name.trim()][0];
  return ch ? ch.toLocaleUpperCase() : "?";
}

/** Two colours closer than this (degrees of hue) look alike in a chart. */
export const MIN_HUE_GAP = 24;

/**
 * Colours for a list shown together (a top, a race), in input order.
 * An artist keeps their own colour unless an earlier row already has a
 * colour of nearly the same hue; then, like artists without one, they
 * take their hashed palette slot, or the next free slot whose hue is far
 * enough from the colours already used. Past the palette size, colours
 * repeat.
 */
export function distinctArtistColors(
  rows: readonly { mbid?: string | null; name: string }[],
): ArtistColor[] {
  const n = ARTIST_PALETTE.length;
  const takenSlots = new Set<number>();
  // Hues already shown, and those of artists' own colours: an own colour
  // must be far from both; a palette slot only from the own colours (the
  // palette itself is spread by slot, as before).
  const usedHues: number[] = [];
  const ownHues: number[] = [];
  const far = (bg: string, from: number[]) => {
    const h = hueOf(bg);
    return h === null || from.every((u) => hueDistance(u, h) >= MIN_HUE_GAP);
  };
  const farEnough = (bg: string) => far(bg, ownHues);
  const use = (c: ArtistColor, own = false) => {
    const h = hueOf(c.bg);
    if (h !== null) {
      usedHues.push(h);
      if (own) ownHues.push(h);
    }
    return c;
  };
  return rows.map(({ mbid, name }) => {
    const own = ownArtistColor(mbid);
    if (own && far(own.bg, usedHues)) return use(own, true);
    const start = hashedSlot(mbid, name);
    if (takenSlots.size >= n) return use(ARTIST_PALETTE[start]);
    let fallback = -1;
    for (let i = 0; i < n; i++) {
      const slot = (start + i) % n;
      if (takenSlots.has(slot)) continue;
      if (fallback === -1) fallback = slot;
      if (farEnough(ARTIST_PALETTE[slot].bg)) {
        fallback = slot;
        break;
      }
    }
    takenSlots.add(fallback);
    return use(ARTIST_PALETTE[fallback]);
  });
}
