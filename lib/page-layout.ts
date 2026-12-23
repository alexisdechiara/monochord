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
    "week",
    "year",
    "all-time",
    "highlights",
    "kpis",
    "insight",
    "recent",
    "loves",
    "calendar",
    "records",
    "months",
    "hours",
    "genres",
    "top-artists",
    "top-albums",
    "world-map",
    "relations",
    "releases",
    "memories",
    "rediscover",
    "concerts",
  ],
} as const satisfies Record<LayoutPage, readonly string[]>;
export type BlockId<P extends LayoutPage = LayoutPage> = (typeof PAGE_BLOCKS)[P][number];

/** Share of a large screen's row, in sixths. Phones always stack. */
export const BLOCK_WIDTHS = ["full", "two-thirds", "half", "third"] as const;
export type BlockWidth = (typeof BLOCK_WIDTHS)[number];

/**
 * Flex sizes, so blocks grow in proportion when their row has room left.
 * Literal class names so Tailwind sees them. The pixel taken off keeps
 * rounding from pushing the last block of a full row to the next line.
 */
export const WIDTH_CLASS: Record<BlockWidth, string> = {
  full: "lg:basis-full",
  "two-thirds": "lg:grow-4 lg:basis-[calc((100%+var(--page-gap))*4/6-var(--page-gap)-1px)]",
  half: "lg:grow-3 lg:basis-[calc((100%+var(--page-gap))*3/6-var(--page-gap)-1px)]",
  third: "lg:grow-2 lg:basis-[calc((100%+var(--page-gap))*2/6-var(--page-gap)-1px)]",
};
/** Columns out of 6, for the admin's preview. */
export const WIDTH_COLUMNS: Record<BlockWidth, number> = {
  full: 6,
  "two-thirds": 4,
  half: 3,
  third: 2,
};

/** Blocks the owner writes: a note, or an uploaded picture. */
export const CUSTOM_BLOCK_RE = /^(text|image)-[a-z0-9]{4,12}$/;
export const MAX_CUSTOM_BLOCKS = 12;
/** Uploaded pictures are served by /media/<id>.avif (lib/media.ts). */
export const MEDIA_ID_RE = /^[a-z0-9]{8,24}$/;
/** Largest picture the owner can upload. */
export const MAX_UPLOAD_BYTES = 8 * 1024 * 1024;

export const textContentSchema = z.object({
  kind: z.literal("text"),
  title: z.string().trim().max(80).default(""),
  /** Plain text; blank lines separate paragraphs. Never HTML. */
  body: z.string().max(4000).default(""),
});
export const imageContentSchema = z.object({
  kind: z.literal("image"),
  media: z.string().regex(MEDIA_ID_RE).nullable().default(null),
  alt: z.string().trim().max(200).default(""),
  caption: z.string().trim().max(200).default(""),
});
export const blockContentSchema = z.discriminatedUnion("kind", [textContentSchema, imageContentSchema]);
export type BlockContent = z.output<typeof blockContentSchema>;

export const blockSchema = z.object({
  id: z.string().max(40),
  visible: z.boolean().default(true),
  width: z.enum(BLOCK_WIDTHS).default("full"),
  /** false: hidden below the large breakpoint. */
  mobile: z.boolean().default(true),
  /** Only on the owner's own blocks (`text-…`, `image-…`). */
  content: blockContentSchema.optional(),
});
export type Block = z.output<typeof blockSchema>;

export const pageLayoutSchema = z.object({
  version: z.literal(1).default(1),
  blocks: z.array(blockSchema).max(40),
});
export type PageLayout = z.output<typeof pageLayoutSchema>;

/** The latest listens, with the latest loves on their right. */
const LATEST_BLOCKS: Block[] = [
  { id: "recent", visible: true, width: "two-thirds", mobile: true },
  { id: "loves", visible: true, width: "third", mobile: true },
];
/** Blocks that showed the latest listens for a while: `LATEST_BLOCKS` took their place back. */
const RETIRED_LATEST = new Set(["now", "before"]);

/**
 * Monochord's own arrangement: the latest listens and loves, the year, since
 * the beginning. The other blocks are off, for the owner to bring back.
 */
export const DEFAULT_LAYOUTS: Record<LayoutPage, PageLayout> = {
  overview: {
    version: 1,
    blocks: [
      // Now.
      ...LATEST_BLOCKS,
      { id: "week", visible: true, width: "full", mobile: true },
      { id: "concerts", visible: true, width: "full", mobile: true },
      // The last 12 months.
      { id: "year", visible: true, width: "full", mobile: true },
      { id: "calendar", visible: true, width: "full", mobile: true },
      { id: "top-artists", visible: true, width: "half", mobile: true },
      { id: "genres", visible: true, width: "half", mobile: true },
      // Since the first listen.
      { id: "all-time", visible: true, width: "full", mobile: true },
      { id: "relations", visible: true, width: "two-thirds", mobile: true },
      { id: "highlights", visible: true, width: "third", mobile: true },
      // Off by default, one click away in Admin › Layout.
      { id: "kpis", visible: false, width: "full", mobile: true },
      { id: "insight", visible: false, width: "full", mobile: true },
      { id: "records", visible: false, width: "full", mobile: true },
      { id: "months", visible: false, width: "half", mobile: true },
      { id: "hours", visible: false, width: "half", mobile: true },
      { id: "top-albums", visible: false, width: "half", mobile: true },
      { id: "world-map", visible: false, width: "full", mobile: true },
      { id: "releases", visible: false, width: "full", mobile: true },
      { id: "memories", visible: false, width: "half", mobile: true },
      { id: "rediscover", visible: false, width: "half", mobile: true },
    ],
  },
};

/**
 * Blocks of the three-part overview that show again what a layout saved
 * before them already has: they join it hidden.
 */
const THREE_PART_BLOCKS = new Set<string>(["week", "year", "all-time", "highlights"]);

/**
 * The saved layout made safe for the current code: unknown blocks are
 * dropped, duplicates removed, and blocks added in a later version are
 * appended shown, so an old layout never hides a new feature by accident.
 * Two exceptions: the blocks of the three-part overview are appended hidden
 * to a layout saved before it (they would double the saved ones), and a
 * layout that shows a retired "last listen" block gets the latest listens and
 * loves at that place, unless it already shows them.
 */
export function resolveLayout(page: LayoutPage, saved: unknown): PageLayout {
  const fallback = DEFAULT_LAYOUTS[page];
  const parsed = pageLayoutSchema.safeParse(saved);
  if (!parsed.success) return fallback;
  const known = new Set<string>(PAGE_BLOCKS[page]);
  const seen = new Set<string>();
  const blocks: Block[] = [];
  let custom = 0;
  const shows = (id: string) => parsed.data.blocks.some((b) => b.id === id && b.visible);
  for (const b of parsed.data.blocks) {
    if (RETIRED_LATEST.has(b.id) && b.visible) {
      for (const latest of LATEST_BLOCKS) {
        if (seen.has(latest.id) || shows(latest.id)) continue;
        seen.add(latest.id);
        blocks.push(latest);
      }
      continue;
    }
    if (seen.has(b.id)) continue;
    if (known.has(b.id)) {
      seen.add(b.id);
      blocks.push({ id: b.id, visible: b.visible, width: b.width, mobile: b.mobile });
      continue;
    }
    const m = CUSTOM_BLOCK_RE.exec(b.id);
    if (!m || !b.content || b.content.kind !== m[1] || custom >= MAX_CUSTOM_BLOCKS) continue;
    seen.add(b.id);
    custom++;
    blocks.push(b);
  }
  for (const b of fallback.blocks) {
    if (seen.has(b.id)) continue;
    blocks.push({ ...b, visible: !THREE_PART_BLOCKS.has(b.id) });
  }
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

/** Swap a shown block with the one shown before (-1) or after (1) it, whatever hidden blocks lie between. */
export function moveVisibleBlock(layout: PageLayout, id: string, step: -1 | 1): PageLayout {
  const shown = visibleBlocks(layout).map((b) => b.id);
  const i = shown.indexOf(id);
  const other = shown[i + step];
  if (i < 0 || !other) return layout;
  const blocks = [...layout.blocks];
  const a = blocks.findIndex((b) => b.id === id);
  const b = blocks.findIndex((x) => x.id === other);
  [blocks[a], blocks[b]] = [blocks[b], blocks[a]];
  return { ...layout, blocks };
}

/** Rows of six columns, as a browser would pack them in order. */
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
export const OPTIONAL_TABS = ["listens", "stats", "loves", "relations"] as const;
export type OptionalTab = (typeof OPTIONAL_TABS)[number];

export const globalLayoutSchema = z.object({
  width: z.enum(CONTENT_WIDTHS).default("normal"),
  density: z.enum(DENSITIES).default("comfortable"),
  hiddenTabs: z.array(z.enum(OPTIONAL_TABS)).max(OPTIONAL_TABS.length).default([]),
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

/** A new note or picture block, appended at the end. */
export function addCustomBlock(layout: PageLayout, kind: "text" | "image", random: () => number = Math.random): PageLayout {
  const id = `${kind}-${Math.floor(random() * 36 ** 8).toString(36).padStart(8, "0")}`;
  const content: BlockContent =
    kind === "text"
      ? { kind, title: "", body: "" }
      : { kind, media: null, alt: "", caption: "" };
  return { ...layout, blocks: [...layout.blocks, { id, visible: true, width: "full", mobile: true, content }] };
}

export function isCustomBlock(b: Block): boolean {
  return CUSTOM_BLOCK_RE.test(b.id);
}

/** Paragraphs of a note: blank lines split, single line breaks kept. */
export function paragraphs(body: string): string[] {
  return body
    .split(/\n\s*\n/)
    .map((p) => p.trim())
    .filter(Boolean);
}

// ---------------------------------------------------------------------------
// Versions: every save keeps the previous arrangement.

export const MAX_VERSIONS = 10;

export const layoutVersionSchema = z.object({
  savedAt: z.number(),
  layout: pageLayoutSchema,
});
export const layoutVersionsSchema = z.array(layoutVersionSchema).max(MAX_VERSIONS);
export type LayoutVersion = z.output<typeof layoutVersionSchema>;

/** Versions after replacing `previous` (newest first, capped, no back-to-back duplicates). */
export function pushVersion(versions: LayoutVersion[], previous: PageLayout, now: number): LayoutVersion[] {
  if (versions[0] && JSON.stringify(versions[0].layout) === JSON.stringify(previous)) return versions;
  return [{ savedAt: now, layout: previous }, ...versions].slice(0, MAX_VERSIONS);
}

/** Media ids a layout's picture blocks point at. */
export function usedMedia(layout: PageLayout): string[] {
  return layout.blocks.flatMap((b) => (b.content?.kind === "image" && b.content.media ? [b.content.media] : []));
}

/** A note with no title and no text, or a picture not uploaded yet: shown nowhere. */
export function isEmptyCustomBlock(b: Block): boolean {
  const c = b.content;
  if (!c) return true;
  return c.kind === "text" ? !c.title && paragraphs(c.body).length === 0 : !c.media;
}
