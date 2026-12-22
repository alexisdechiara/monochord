import type { MetadataRoute } from "next";
import { getLocale, getTranslations } from "next-intl/server";
import { getGlobalLayout } from "@/lib/page-layout-server";
import { getActiveTheme } from "@/lib/theme-server";
import { appBackground, appShortcuts } from "@/lib/web-manifest";

/**
 * Makes Monochord installable: it opens from the home screen in its own
 * window, in the visitor's language and the owner's colours. There is no
 * service worker on purpose: browsers don't need one to install a site,
 * and one that caches pages could show an old version after a deploy.
 */
export default async function manifest(): Promise<MetadataRoute.Manifest> {
  const [t, tabs, locale] = await Promise.all([
    getTranslations("Metadata"),
    getTranslations("Tabs"),
    getLocale(),
  ]);
  const background = appBackground(getActiveTheme());
  return {
    id: "/",
    name: "Monochord",
    short_name: "Monochord",
    description: t("description"),
    lang: locale,
    start_url: "/",
    scope: "/",
    display: "standalone",
    background_color: background,
    theme_color: background,
    categories: ["music", "entertainment"],
    icons: [
      { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/icons/icon-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
    shortcuts: appShortcuts(getGlobalLayout().hiddenTabs).map(({ tab, url }) => ({
      name: tabs(tab),
      url,
      icons: [{ src: "/icons/icon-192.png", sizes: "192x192", type: "image/png" }],
    })),
  };
}
