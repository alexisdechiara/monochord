import type { Metadata, Viewport } from "next";
import { siteUrl } from "@/lib/site-url";
import {
  DM_Sans,
  Geist,
  Geist_Mono,
  IBM_Plex_Sans,
  Inter,
  Source_Serif_4,
  Space_Grotesk,
} from "next/font/google";
import { cookies, headers } from "next/headers";
import { NextIntlClientProvider } from "next-intl";
import { getLocale, getTranslations } from "next-intl/server";
import { Providers } from "@/components/providers";
import { Toaster } from "@/components/ui/sonner";
import { DEFAULT_THEME_COOKIE, getActiveTheme } from "@/lib/theme-server";
import { themeCss } from "@/lib/theme";
import { appBackground } from "@/lib/web-manifest";
import { artistColorScript } from "@/lib/artist-color";
import { artistColorsForClient } from "@/lib/artist-color-server";
import { globalLayoutCss } from "@/lib/page-layout";
import { getGlobalLayout } from "@/lib/page-layout-server";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist",
  subsets: ["latin"],
});

// Fonts a theme can pick (lib/theme.ts THEME_FONTS). Not preloaded: the
// browser only downloads the one the active theme uses.
const inter = Inter({ variable: "--font-inter", subsets: ["latin"], preload: false });
const ibmPlexSans = IBM_Plex_Sans({
  variable: "--font-ibm-plex-sans",
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
  preload: false,
});
const dmSans = DM_Sans({ variable: "--font-dm-sans", subsets: ["latin"], preload: false });
const spaceGrotesk = Space_Grotesk({
  variable: "--font-space-grotesk",
  subsets: ["latin"],
  preload: false,
});
const sourceSerif = Source_Serif_4({
  variable: "--font-source-serif",
  subsets: ["latin"],
  preload: false,
});
const fontVariables = [
  geistSans.variable,
  inter.variable,
  ibmPlexSans.variable,
  dmSans.variable,
  spaceGrotesk.variable,
  sourceSerif.variable,
].join(" ");

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export async function generateMetadata(): Promise<Metadata> {
  const [t, locale] = await Promise.all([
    getTranslations("Metadata"),
    getLocale(),
  ]);
  const description = t("description");
  // Read at request time (SITE_URL) so the Docker image isn't tied to
  // one domain. The layout already renders per request (language).
  const SITE_URL = siteUrl();
  return {
    metadataBase: new URL(SITE_URL),
    title: { default: "Monochord", template: "%s · Monochord" },
    description,
    applicationName: "Monochord",
    keywords: ["ListenBrainz", "MusicBrainz"],
    openGraph: {
      type: "website",
      url: SITE_URL,
      siteName: "Monochord",
      title: "Monochord",
      description,
      locale: locale === "fr" ? "fr_FR" : "en_GB",
      // Pages without their own image (login, setup…) show the overview's.
      images: [{ url: "/og/overview.png", width: 1200, height: 630 }],
    },
    twitter: {
      card: "summary_large_image",
      title: "Monochord",
      description,
      images: ["/og/overview.png"],
    },
    robots: { index: true, follow: true },
    // iOS reads these when the site is added to the home screen; Android
    // and desktop browsers read `app/manifest.ts`.
    appleWebApp: { capable: true, title: "Monochord", statusBarStyle: "default" },
  };
}

/** Status bar colour; `<SystemBarColor>` follows the visitor's light / dark choice. */
export function generateViewport(): Viewport {
  return { themeColor: appBackground(getActiveTheme()) };
}

export default async function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  const [locale, cookieStore, headerStore] = await Promise.all([
    getLocale(),
    cookies(),
    headers(),
  ]);
  // `?default-theme=1` (see proxy.ts) shows Monochord's own look to this
  // browser, a way back if a theme ever made the admin unreadable.
  const forceDefault =
    headerStore.get("x-monochord-default-theme") === "1" ||
    (headerStore.get("x-monochord-default-theme") !== "0" &&
      cookieStore.get(DEFAULT_THEME_COOKIE)?.value === "1");
  const theme = forceDefault ? null : getActiveTheme();
  const layoutCss = globalLayoutCss(getGlobalLayout());
  return (
    <html
      lang={locale}
      suppressHydrationWarning
      className={`${fontVariables} ${geistMono.variable} h-full antialiased`}
    >
      {theme || layoutCss ? (
        <head>
          {theme ? (
            <style id="monochord-theme" dangerouslySetInnerHTML={{ __html: themeCss(theme) }} />
          ) : null}
          {layoutCss ? (
            <style id="monochord-layout" dangerouslySetInnerHTML={{ __html: layoutCss }} />
          ) : null}
        </head>
      ) : null}
      {/* Body uses natural document flow — no sticky-footer pattern.
          Content-shorter-than-viewport pages would otherwise inflate
          the main column with `flex-1` to push the footer to the
          bottom, creating an awkward dead-zone between content and
          footer (e.g. followers lists with three entries). The
          footer flowing right after content reads cleaner across the
          range of page lengths we have. */}
      <body className="bg-background text-foreground">
        {/* Artists' own colours (lib/artist-color.ts), set before React
            starts so the browser paints what the server rendered. */}
        <script dangerouslySetInnerHTML={{ __html: artistColorScript(artistColorsForClient()) }} />
        <NextIntlClientProvider>
          <Providers>{children}</Providers>
        </NextIntlClientProvider>
        <Toaster />
      </body>
    </html>
  );
}
