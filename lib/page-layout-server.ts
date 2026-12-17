import "server-only";

import { readdir, stat } from "node:fs/promises";
import path from "node:path";

import { z } from "zod";

import { deleteMedia, mediaDir } from "@/lib/media";
import { getSetting, setSetting } from "@/lib/settings";
import {
  DEFAULT_GLOBAL_LAYOUT,
  LAYOUT_PAGES,
  globalLayoutSchema,
  layoutVersionsSchema,
  pushVersion,
  resolveLayout,
  usedMedia,
  type GlobalLayout,
  type LayoutPage,
  type LayoutVersion,
  type PageLayout,
} from "@/lib/page-layout";

const pageKey = (page: LayoutPage) => `layout.${page}`;
const versionsKey = (page: LayoutPage) => `layout.${page}.versions`;
const GLOBAL_KEY = "layout.global";

export function getPageLayout(page: LayoutPage): PageLayout {
  return resolveLayout(page, getSetting<unknown>(pageKey(page), z.unknown(), undefined));
}

/** Earlier arrangements, newest first (each save keeps the one it replaced). */
export function getLayoutVersions(page: LayoutPage): LayoutVersion[] {
  return getSetting(versionsKey(page), layoutVersionsSchema, []).map((v) => ({
    savedAt: v.savedAt,
    layout: resolveLayout(page, v.layout),
  }));
}

export function savePageLayout(page: LayoutPage, layout: PageLayout | null): boolean {
  const previous = getPageLayout(page);
  const versions = pushVersion(getLayoutVersions(page), previous, Date.now());
  if (!setSetting(pageKey(page), layout ?? undefined)) return false;
  setSetting(versionsKey(page), versions);
  void pruneMedia();
  return true;
}

/** Deletes uploaded pictures no layout or saved version still uses. */
async function pruneMedia(): Promise<void> {
  try {
    const keep = new Set<string>();
    for (const page of LAYOUT_PAGES) {
      for (const id of usedMedia(getPageLayout(page))) keep.add(id);
      for (const v of getLayoutVersions(page)) for (const id of usedMedia(v.layout)) keep.add(id);
    }
    const files = await readdir(mediaDir()).catch(() => [] as string[]);
    // Leave pictures uploaded in the last hour: the owner may not have saved yet.
    const ids = new Set(files.map((f) => f.replace(/\.(avif|webp)$/, "")));
    for (const id of ids) {
      if (keep.has(id)) continue;
      const s = await stat(path.join(mediaDir(), `${id}.avif`)).catch(() => null);
      if (s && Date.now() - s.mtimeMs < 60 * 60 * 1000) continue;
      await deleteMedia(id);
    }
  } catch {
    // Cleanup is best effort.
  }
}

export function getGlobalLayout(): GlobalLayout {
  return getSetting(GLOBAL_KEY, globalLayoutSchema, DEFAULT_GLOBAL_LAYOUT);
}

export function saveGlobalLayout(layout: GlobalLayout | null): boolean {
  return setSetting(GLOBAL_KEY, layout ?? undefined);
}
