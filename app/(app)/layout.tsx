import type { ReactNode } from "react";
import { getTranslations } from "next-intl/server";
import { currentViewer } from "@/lib/owner";
import { isOwnerName, ownerUsername } from "@/lib/owner-name";
import { SiteHeader } from "@/components/layout/site-header";
import { SiteFooter } from "@/components/layout/site-footer";
import { LovedTracksProvider } from "@/components/achordion/loved-tracks-provider";
import { getUserLovedRecordings } from "@/lib/clients/listenbrainz";

export default async function AppLayout({ children }: { children: ReactNode }) {
  // Loved-track state only feeds the owner's love / unlove controls.
  const viewer = await currentViewer();
  const username = isOwnerName(viewer) ? viewer : null;

  let initialLoved: string[] = [];
  if (username) {
    try {
      const set = await getUserLovedRecordings(username);
      initialLoved = [...set];
    } catch {
      // A failed loved-tracks fetch must not block the page; fall back to empty.
      initialLoved = [];
    }
  }

  const t = await getTranslations("Layout");
  const body = (
    <>
      {/* First tab stop: jumps past the site header to the page. */}
      <a
        href="#main"
        className="bg-background text-foreground ring-ring sr-only z-50 rounded-md px-3 py-2 text-sm font-medium shadow focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:ring-2"
      >
        {t("skipToContent")}
      </a>
      <SiteHeader owner={ownerUsername()} />
      {/* At least one screen tall (minus the 3.5 rem header): while a page
          streams in, the footer stays below the fold instead of jumping
          down each time a section arrives (layout shift on phones). */}
      <main id="main" tabIndex={-1} className="min-h-[calc(100svh-3.5rem)] outline-none">{children}</main>
      <SiteFooter />
    </>
  );

  if (!username) return body;

  return (
    <LovedTracksProvider initialLoved={initialLoved}>{body}</LovedTracksProvider>
  );
}
