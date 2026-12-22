/**
 * What the installed app (`app/manifest.ts`) takes from the owner's
 * settings. Pure, so it can be tested.
 */
import { parseColor, toHex } from "./color.ts";
import { DEFAULT_LIGHT, type Theme } from "./theme.ts";

/** Background of the light theme as `#rrggbb`: launch screen and system bar. */
export function appBackground(theme: Pick<Theme, "light"> | null): string {
  const color = parseColor(theme?.light.background ?? "") ?? parseColor(DEFAULT_LIGHT.background)!;
  return toHex(color);
}

/** The app icon's long-press menu, minus the tabs the owner hides. */
export const APP_SHORTCUTS = [
  { tab: "listens", url: "/listens" },
  { tab: "stats", url: "/stats" },
  { tab: "loves", url: "/loves" },
] as const;

export function appShortcuts(hiddenTabs: readonly string[]) {
  return APP_SHORTCUTS.filter(({ tab }) => !hiddenTabs.includes(tab));
}
