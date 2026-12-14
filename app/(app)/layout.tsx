import type { ReactNode } from "react";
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

  const body = (
    <>
      <SiteHeader owner={ownerUsername()} />
      <main>{children}</main>
      <SiteFooter />
    </>
  );

  if (!username) return body;

  return (
    <LovedTracksProvider initialLoved={initialLoved}>{body}</LovedTracksProvider>
  );
}
