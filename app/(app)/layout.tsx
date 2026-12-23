import type { ReactNode } from "react";
import { getTranslations } from "next-intl/server";
import { currentViewer } from "@/lib/owner";
import { isOwnerName, ownerUsername } from "@/lib/owner-name";
import { SiteHeader } from "@/components/layout/site-header";
import { BottomNav } from "@/components/layout/bottom-nav";
import { SiteFooter } from "@/components/layout/site-footer";
import { LovedTracksProvider } from "@/components/achordion/loved-tracks-provider";
import { UpstreamStatusDialog } from "@/components/achordion/upstream-status-dialog";
import { UpstreamWatcher } from "@/components/achordion/upstream-watcher";
import { getUserLovedRecordings } from "@/lib/clients/listenbrainz";
import { getGlobalLayout } from "@/lib/page-layout-server";
import { pendingActions } from "@/lib/outbox";
import { withPendingLoves } from "@/lib/outbox-core";

export default async function AppLayout({ children }: { children: ReactNode }) {
  const viewer = await currentViewer();
  // Loved-track state only feeds the owner's love / unlove controls. Not
  // awaited: the page is painted whether ListenBrainz has answered or not,
  // and the hearts fill in when it does (null: it couldn't say).
  const loved =
    viewer && isOwnerName(viewer)
      ? getUserLovedRecordings(viewer).then((set) => [...withPendingLoves(set, pendingActions(viewer))], () => null)
      : null;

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
      <BottomNav hidden={getGlobalLayout().hiddenTabs} />
      {/* "See more" on a ListenBrainz error (banner, notification, error
          page) opens this one dialog; the watcher tells the owner when
          calls fail behind their back. */}
      <UpstreamStatusDialog />
      <UpstreamWatcher />
    </>
  );

  if (!loved) return body;

  return <LovedTracksProvider loved={loved}>{body}</LovedTracksProvider>;
}
