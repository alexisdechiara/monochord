/**
 * Sharing: the cards that can be shared on their own, the options of
 * the embed code and the URLs built from them. Pure module, used by the
 * share panel (client), the embed page and the Open Graph routes.
 *
 * URLs:
 *   /embed/card/<id>?period=&theme=   one card alone, for an iframe
 *   /og/<page>.png                    a page's preview image
 *   /og/relations.png?format=         the Relations map, in a shape to post
 *   /og/card/<id>.png?period=         a card's preview image
 *   /<page>?card=<id>&period=#<id>    the copied link: opens the page on
 *                                     the card and gives the card's preview
 */
import type { StoredListen } from "./listen-history-core.ts";
import { makeLocalizer, monthIndex } from "./overview-stats.ts";

export const SHARE_PERIODS = ["30d", "90d", "1y", "all"] as const;
export type SharePeriod = (typeof SHARE_PERIODS)[number];
export const DEFAULT_PERIOD: SharePeriod = "1y";

export const EMBED_THEMES = ["light", "dark", "auto"] as const;
export type EmbedTheme = (typeof EMBED_THEMES)[number];

export const EMBED_SIZES = ["small", "medium", "full"] as const;
export type EmbedSize = (typeof EMBED_SIZES)[number];
export const EMBED_SIZE_PX: Record<EmbedSize, { width: number | "100%"; height: number }> = {
  small: { width: 400, height: 300 },
  medium: { width: 600, height: 400 },
  full: { width: "100%", height: 400 },
};

/** Profile pages, by route. Their slug names the preview image. */
export const SHARE_PAGES = {
  overview: "/",
  listens: "/listens",
  stats: "/stats",
  loves: "/loves",
  relations: "/relations",
} as const;
export type SharePage = keyof typeof SHARE_PAGES;

export function pageFromPath(path: string): SharePage | null {
  const found = (Object.keys(SHARE_PAGES) as SharePage[]).find((p) => SHARE_PAGES[p] === path);
  return found ?? null;
}

/** Shapes of the Relations map's picture: a link preview, a post, a story. */
export const PICTURE_FORMATS = {
  landscape: { width: 1200, height: 630 },
  square: { width: 1080, height: 1080 },
  story: { width: 1080, height: 1920 },
} as const;
export type PictureFormat = keyof typeof PICTURE_FORMATS;

export function parsePictureFormat(raw: string | null | undefined): PictureFormat {
  return raw && Object.hasOwn(PICTURE_FORMATS, raw) ? (raw as PictureFormat) : "landscape";
}

/** What a Relations address points at (an artist, a way between two): kept in the link that is shared. */
export function relationsView(search: string): string {
  const params = new URLSearchParams(search);
  return query([["artist", params.get("artist")], ["to", params.get("artist") ? params.get("to") : null]]);
}

/**
 * Cards that can be shared alone. The id is also the card's `id`
 * attribute on its page, so the copied link scrolls to it.
 * `period`: whether the embed offers a period choice.
 */
export const SHARE_CARDS = {
  "top-artists": { page: "overview", period: true },
  "top-albums": { page: "overview", period: true },
  months: { page: "overview", period: false },
  recent: { page: "overview", period: false },
} as const satisfies Record<string, { page: SharePage; period: boolean }>;
export type ShareCardId = keyof typeof SHARE_CARDS;

const first = (raw: string | string[] | undefined | null) =>
  (Array.isArray(raw) ? raw[0] : raw) ?? undefined;

export function parseCardId(raw: string | string[] | undefined | null): ShareCardId | null {
  const v = first(raw);
  return v && Object.hasOwn(SHARE_CARDS, v) ? (v as ShareCardId) : null;
}

export function parsePeriod(raw: string | string[] | undefined | null): SharePeriod {
  const v = first(raw);
  return (SHARE_PERIODS as readonly string[]).includes(v ?? "") ? (v as SharePeriod) : DEFAULT_PERIOD;
}

export function parseTheme(raw: string | string[] | undefined | null): EmbedTheme {
  const v = first(raw);
  return (EMBED_THEMES as readonly string[]).includes(v ?? "") ? (v as EmbedTheme) : "auto";
}

const query = (pairs: [string, string | null | undefined][]) => {
  const q = new URLSearchParams();
  for (const [k, v] of pairs) if (v) q.set(k, v);
  const s = q.toString();
  return s ? `?${s}` : "";
};

const trimOrigin = (origin: string) => origin.replace(/\/+$/, "");

/** The link a visitor copies or sends. */
export function shareLink(
  origin: string,
  page: SharePage,
  card?: ShareCardId | null,
  period?: SharePeriod | null,
): string {
  const base = `${trimOrigin(origin)}${SHARE_PAGES[page]}`;
  if (!card) return base;
  const per = SHARE_CARDS[card].period ? (period ?? DEFAULT_PERIOD) : null;
  return `${base}${query([["card", card], ["period", per]])}#${card}`;
}

export function embedSrc(
  origin: string,
  card: ShareCardId,
  opts: { period?: SharePeriod | null; theme?: EmbedTheme },
): string {
  const per = SHARE_CARDS[card].period ? (opts.period ?? DEFAULT_PERIOD) : null;
  const theme = opts.theme && opts.theme !== "auto" ? opts.theme : null;
  return `${trimOrigin(origin)}/embed/card/${card}${query([["period", per], ["theme", theme]])}`;
}

/** Preview image path (absolute when an origin is given). */
export function ogImagePath(
  target: { page: SharePage; format?: PictureFormat } | { card: ShareCardId; period?: SharePeriod | null },
  origin = "",
): string {
  const o = trimOrigin(origin);
  if ("page" in target) {
    const shape = target.format && target.format !== "landscape" ? target.format : null;
    return `${o}/og/${target.page}.png${query([["format", shape]])}`;
  }
  const per = SHARE_CARDS[target.card].period ? (target.period ?? DEFAULT_PERIOD) : null;
  return `${o}/og/card/${target.card}.png${query([["period", per]])}`;
}

const escapeAttr = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

export function iframeCode(src: string, size: EmbedSize, title: string): string {
  const { width, height } = EMBED_SIZE_PX[size];
  return (
    `<iframe src="${escapeAttr(src)}" width="${width}" height="${height}" ` +
    `style="border:0;border-radius:12px" loading="lazy" title="${escapeAttr(title)}"></iframe>`
  );
}

/**
 * Listens of a period (newest first in, newest first out).
 * "1y" is the overview's 12 months: the current month and the 11
 * before it, in the display time zone; "30d" / "90d" are rolling days.
 */
export function listensInPeriod(
  listens: StoredListen[],
  period: SharePeriod,
  now: number,
  timeZone: string,
): StoredListen[] {
  if (period === "all") return listens;
  let keep: (l: StoredListen) => boolean;
  if (period === "1y") {
    const local = makeLocalizer(timeZone);
    const n = local(now);
    const firstMonth = monthIndex(n.y, n.m) - 11;
    keep = (l) => {
      const p = local(l.ts);
      return monthIndex(p.y, p.m) >= firstMonth;
    };
  } else {
    const since = now - (period === "30d" ? 30 : 90) * 86_400;
    keep = (l) => l.ts >= since;
  }
  const end = listens.findIndex((l) => !keep(l));
  return end === -1 ? listens : listens.slice(0, end);
}
