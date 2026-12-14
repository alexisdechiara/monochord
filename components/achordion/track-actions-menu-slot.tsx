"use client";

import { useSession } from "next-auth/react";
import { TrackActionsMenu, type TrackRef } from "./track-actions-menu";

/**
 * Thin client wrapper that reads the session via `useSession()` and
 * renders `<TrackActionsMenu>` for the owner only. The server render has
 * no session, so the HTML is identical for everyone and never contains
 * write controls; the server actions check `requireOwner()` again.
 */
export function TrackActionsMenuSlot({ track }: { track: TrackRef }) {
  const { data: session } = useSession();
  const viewerName = session?.user?.isOwner ? session.user.mbUsername : null;
  if (!viewerName) return null;
  return <TrackActionsMenu track={track} viewer={{ mbUsername: viewerName }} />;
}
