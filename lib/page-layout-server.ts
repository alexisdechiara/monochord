import "server-only";

import { z } from "zod";

import { getSetting, setSetting } from "@/lib/settings";
import {
  DEFAULT_GLOBAL_LAYOUT,
  globalLayoutSchema,
  resolveLayout,
  type GlobalLayout,
  type LayoutPage,
  type PageLayout,
} from "@/lib/page-layout";

const pageKey = (page: LayoutPage) => `layout.${page}`;
const GLOBAL_KEY = "layout.global";

export function getPageLayout(page: LayoutPage): PageLayout {
  return resolveLayout(page, getSetting<unknown>(pageKey(page), z.unknown(), undefined));
}

export function savePageLayout(page: LayoutPage, layout: PageLayout | null): boolean {
  return setSetting(pageKey(page), layout ?? undefined);
}

export function getGlobalLayout(): GlobalLayout {
  return getSetting(GLOBAL_KEY, globalLayoutSchema, DEFAULT_GLOBAL_LAYOUT);
}

export function saveGlobalLayout(layout: GlobalLayout | null): boolean {
  return setSetting(GLOBAL_KEY, layout ?? undefined);
}
