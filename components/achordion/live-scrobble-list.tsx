"use client";

import { useState } from "react";
import { useSession } from "next-auth/react";
import type { Listen } from "@/lib/clients/listenbrainz";
import { ScrobbleList } from "./scrobble-list";
import { TrackActionsMenu } from "./track-actions-menu";
import { listenRowKey, listenTrackRef } from "@/lib/listen-ref";
import { useRecentListens } from "./use-recent-listens";

/**
 * Recent listens that auto-update as new scrobbles arrive
 * (`useRecentListens`).
 *
 * For signed-in viewers we also slot a `<TrackActionsMenu>` (⋮) into
 * each row's right edge. We use `useSession()` rather than threading
 * a `viewer` prop from the server so the parent page (`/user/[name]`)
 * can stay edge-cacheable — calling `auth()` server-side would
 * dynamic-render every variant.
 */
export function LiveScrobbleList({
  username,
  initialListens,
  limit,
  bare,
}: {
  username: string;
  initialListens: Listen[];
  /** Show at most this many rows (the poll route returns more). */
  limit?: number;
  bare?: boolean;
}) {
  const [listens] = useRecentListens(username, initialListens, limit);
  const [hidden, setHidden] = useState<Set<string>>(() => new Set());

  const { data: session } = useSession();
  // Owner-only: visitors (and the server render) get no write controls.
  const viewerName = session?.user?.isOwner ? session.user.mbUsername : null;
  const viewer = viewerName ? { mbUsername: viewerName } : null;
  return (
    <ScrobbleList bare={bare}
      listens={hidden.size ? listens.filter((l) => !hidden.has(listenRowKey(l))) : listens}
      renderTrailing={(listen) =>
        viewer ? (
          <TrackActionsMenu
            track={listenTrackRef(listen, username)}
            viewer={viewer}
            // Hidden rows stay hidden across poll ticks during the undo window.
            onHide={() => setHidden((prev) => new Set(prev).add(listenRowKey(listen)))}
            onRestore={() =>
              setHidden((prev) => {
                const next = new Set(prev);
                next.delete(listenRowKey(listen));
                return next;
              })
            }
          />
        ) : null
      }
    />
  );
}
