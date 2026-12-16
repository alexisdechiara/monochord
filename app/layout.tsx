import type { Metadata } from "next";
import { siteUrl } from "@/lib/site-url";
import { Geist, Geist_Mono } from "next/font/google";
import { NextIntlClientProvider } from "next-intl";
import { getLocale, getTranslations } from "next-intl/server";
import { Providers } from "@/components/providers";
import { Toaster } from "@/components/ui/sonner";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-sans",
  subsets: ["latin"],
});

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
  };
}

export default async function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  const locale = await getLocale();
  return (
    <html
      lang={locale}
      suppressHydrationWarning
      className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}
    >
      {/* Body uses natural document flow — no sticky-footer pattern.
          Content-shorter-than-viewport pages would otherwise inflate
          the main column with `flex-1` to push the footer to the
          bottom, creating an awkward dead-zone between content and
          footer (e.g. followers lists with three entries). The
          footer flowing right after content reads cleaner across the
          range of page lengths we have. */}
      <body className="bg-background text-foreground">
        <NextIntlClientProvider>
          <Providers>{children}</Providers>
        </NextIntlClientProvider>
        <Toaster />
      </body>
    </html>
  );
}
