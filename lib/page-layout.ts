/**
 * Page layouts the owner arranges in Admin › Layout: which blocks a
 * profile page shows, in what order, how wide on a large screen, and
 * whether they show on a phone. Plus the site-wide settings (content
 * width, spacing, visible tabs). Pure and client-safe.
 */
import { z } from "zod";

export const LAYOUT_PAGES = ["overview"] as const;
export type LayoutPage = (typeof LAYOUT_PAGES)[number];

export const PAGE_BLOCKS = {
  overview: [
    "kpis",
    "recent",
    "loves",
    "calendar",
    "months",
    "hours",
    "genres",
    "top-artists",
    "top-albums",
  ],
} as const satisfies Record<LayoutPage, readonly string[]>;
export type BlockId<P extends LayoutPage = LayoutPage> = (typeof PAGE_BLOCKS)[P][number];

/** Share of a large screen's 6-column grid. Phones always stack. */
export const BLOCK_WIDTHS = ["full", "two-thirds", "half", "third"] as const;
export type BlockWidth = (typeof BLOCK_WIDTHS)[number];

/** Literal class names so Tailwind sees them. */
export const WIDTH_CLASS: Record<BlockWidth, string> = {
  full: "lg:col-span-6",
  "two-thirds": "lg:col-span-4",
  half: "lg:col-span-3",
  third: "lg:col-span-2",
};
/** Columns out of 6, for the admin's schematic preview. */
export const WIDTH_COLUMNS: Record<BlockWidth, number> = {
  full: 6,
  "two-thirds": 4,
  half: 3,
  third: 2,
};

export const blockSchema = z.object({
  id: z.string().max(40),
  visible: z.boolean().default(true),
  width: z.enum(BLOCK_WIDTHS).default("full"),
  /** false: hidden below the large breakpoint. */
  mobile: z.boolean().default(true),
});
export type Block = z.output<typeof blockSchema>;

export const pageLayoutSchema = z.object({
  version: z.literal(1).default(1),
  blocks: z.array(blockSchema).max(40),
});
export type PageLayout = z.output<typeof pageLayoutSchema>;

/** Monochord's own arrangement (the overview as designed). */
export const DEFAULT_LAYOUTS: Record<LayoutPage, PageLayout> = {
  overview: {
    version: 1,
    blocks: [
      { id: "kpis", visible: true, width: "full", mobile: true },
      { id: "recent", visible: true, width: "half", mobile: true },
      { id: "loves", visible: true, width: "half", mobile: true },
      { id: "calendar", visible: true, width: "full", mobile: true },
      { id: "months", visible: true, width: "third", mobile: true },
      { id: "hours", visible: true, width: "third", mobile: true },
      { id: "genres", visible: true, width: "third", mobile: true },
      { id: "top-artists", visible: true, width: "half", mobile: true },
      { id: "top-albums", visible: true, width: "half", mobile: true },
    ],
  },
};

/**
 * The saved layout made safe for the current code: unknown blocks are
 * dropped, duplicates removed, and blocks added in a later version are
 * appended with their default settings, so an old layout never hides
 * a new feature by accident.
 */
export function resolveLayout(page: LayoutPage, saved: unknown): PageLayout {
  const fallback = DEFAULT_LAYOUTS[page];
  const parsed = pageLayoutSchema.safeParse(saved);
  if (!parsed.success) return fallback;
  const known = new Set<string>(PAGE_BLOCKS[page]);
  const seen = new Set<string>();
  const blocks: Block[] = [];
  for (const b of parsed.data.blocks) {
    if (!known.has(b.id) || seen.has(b.id)) continue;
    seen.add(b.id);
    blocks.push(b);
  }
  for (const b of fallback.blocks) if (!seen.has(b.id)) blocks.push(b);
  return { version: 1, blocks };
}

/** Blocks to render, in order. */
export function visibleBlocks(layout: PageLayout): Block[] {
  return layout.blocks.filter((b) => b.visible);
}

/** Move the block at `from` to `to` (clamped). */
export function moveBlock(layout: PageLayout, from: number, to: number): PageLayout {
  const blocks = [...layout.blocks];
  const target = Math.max(0, Math.min(blocks.length - 1, to));
  if (from < 0 || from >= blocks.length || from === target) return layout;
  const [b] = blocks.splice(from, 1);
  blocks.splice(target, 0, b);
  return { ...layout, blocks };
}

/** Rows of the 6-column grid, as a browser would pack them in order. */
export function packRows(blocks: Block[]): Block[][] {
  const rows: Block[][] = [];
  let row: Block[] = [];
  let used = 0;
  for (const b of blocks) {
    const cols = WIDTH_COLUMNS[b.width];
    if (used + cols > 6 && row.length) {
      rows.push(row);
      row = [];
      used = 0;
    }
    row.push(b);
    used += cols;
  }
  if (row.length) rows.push(row);
  return rows;
}

// ---------------------------------------------------------------------------
// Site-wide settings

export const CONTENT_WIDTHS = ["narrow", "normal", "wide"] as const;
export const DENSITIES = ["comfortable", "compact"] as const;
export const OPTIONAL_TABS = ["listens", "stats", "loves"] as const;
export type OptionalTab = (typeof OPTIONAL_TABS)[number];

export const globalLayoutSchema = z.object({
  width: z.enum(CONTENT_WIDTHS).default("normal"),
  density: z.enum(DENSITIES).default("comfortable"),
  hiddenTabs: z.array(z.enum(OPTIONAL_TABS)).max(3).default([]),
});
export type GlobalLayout = z.output<typeof globalLayoutSchema>;

export const DEFAULT_GLOBAL_LAYOUT: GlobalLayout = {
  width: "normal",
  density: "comfortable",
  hiddenTabs: [],
};

const MAX_WIDTH: Record<GlobalLayout["width"], string> = {
  narrow: "64rem",
  normal: "80rem",
  wide: "96rem",
};
const GAP: Record<GlobalLayout["density"], string> = {
  comfortable: "1rem",
  compact: "0.625rem",
};

/** CSS variables for the site-wide settings; empty when they're the defaults. */
export function globalLayoutCss(g: GlobalLayout): string {
  if (g.width === "normal" && g.density === "comfortable") return "";
  return `html:root{--page-max:${MAX_WIDTH[g.width]};--page-gap:${GAP[g.density]};}`;
}
