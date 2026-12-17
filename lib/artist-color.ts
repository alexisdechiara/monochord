/**
 * One fixed colour per artist, used everywhere an artist gets a colour
 * (avatar fallbacks, bars, treemap, race). Pure and client-safe.
 *
 * The colour comes from a stable hash of the artist's MBID (or name),
 * so it never depends on rank and stays the same on every page and
 * every instance. Ink is white only on violet and near-black on the
 * other hues: every pair is at least 4.5:1.
 */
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

export function artistColor({ mbid, name }: { mbid?: string | null; name: string }): ArtistColor {
  const key = mbid ? mbid.toLowerCase() : name.trim().toLowerCase();
  return ARTIST_PALETTE[hash(key) % ARTIST_PALETTE.length];
}

/** First letter for a fallback tile ("The Cure" → "T"). */
export function artistInitial(name: string): string {
  const ch = [...name.trim()][0];
  return ch ? ch.toLocaleUpperCase() : "?";
}

/**
 * Colours for a list shown together (a top, a race): each artist keeps
 * its hashed slot unless an earlier row already took it, then moves to
 * the next free slot. Past the palette size, colours repeat. The result
 * is in the input order.
 */
export function distinctArtistColors(
  rows: readonly { mbid?: string | null; name: string }[],
): ArtistColor[] {
  const taken = new Set<number>();
  const n = ARTIST_PALETTE.length;
  return rows.map(({ mbid, name }) => {
    const key = mbid ? mbid.toLowerCase() : name.trim().toLowerCase();
    let slot = hash(key) % n;
    if (taken.size < n) {
      while (taken.has(slot)) slot = (slot + 1) % n;
      taken.add(slot);
    }
    return ARTIST_PALETTE[slot];
  });
}
