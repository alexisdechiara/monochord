import "server-only";

import { z } from "zod";

import { getSetting, setSetting } from "@/lib/settings";
import { completeTheme, type Theme } from "@/lib/theme";

export const THEME_SETTING = "theme";

/** Cookie (set from `?default-theme=1`) that shows Monochord's own theme to this browser. */
export const DEFAULT_THEME_COOKIE = "monochord-default-theme";

/** The owner's theme, or null for Monochord's own look. */
export function getActiveTheme(): Theme | null {
  const raw = getSetting<unknown>(THEME_SETTING, z.unknown(), null);
  return raw == null ? null : completeTheme(raw);
}

export function saveTheme(theme: Theme | null): boolean {
  return setSetting(THEME_SETTING, theme ?? undefined);
}
