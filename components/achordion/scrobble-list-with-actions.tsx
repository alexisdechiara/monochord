"use client";

import { useState } from "react";
import { useSession } from "next-auth/react";
import type { Listen } from "@/lib/clients/listenbrainz";
import { editedListen, listenRowKey, listenTrackRef } from "@/lib/listen-ref";
import { ScrobbleList } from "./scrobble-list";
import { TrackActionsMenu } from "./track-actions-menu";
import { LoveButton } from "./love-button";
import { ListenEditForm } from "./listen-edit-form";

/**
 * Static list of listens with the owner's controls on each row: a
 * one-click heart, and a ⋮ menu to edit or delete (8 s undo). No
 * polling: used on `/listens`, where the list is paginated and
 * replacing it mid-page would lose the reader's place.
 *
 * `useSession()` lives here (not in the parent) so the server render
 * is identical for every visitor and never contains write controls.
 */
export function ScrobbleListWithActions({
  username,
  initialListens,
  clockTimeZone,
  bare,
}: {
  username: string;
  initialListens: Listen[];
  clockTimeZone?: string;
  bare?: boolean;
}) {
  const [listens, setListens] = useState<Listen[]>(initialListens);
  const [hidden, setHidden] = useState<Set<string>>(() => new Set());
  const [editing, setEditing] = useState<string | null>(null);

  const { data: session } = useSession();
  // Owner-only: visitors (and the server render) get no write controls.
  const viewerName = session?.user?.isOwner ? session.user.mbUsername : null;
  const viewer = viewerName ? { mbUsername: viewerName } : null;

  const setHiddenKey = (key: string, on: boolean) =>
    setHidden((prev) => {
      const next = new Set(prev);
      if (on) next.add(key);
      else next.delete(key);
      return next;
    });

  return (
    <ScrobbleList
      listens={hidden.size ? listens.filter((l) => !hidden.has(listenRowKey(l))) : listens}
      clockTimeZone={clockTimeZone}
      bare={bare}
      rowKey={(listen) => listenRowKey(listen)}
      renderTrailing={(listen) => {
        if (!viewer) return null;
        const key = listenRowKey(listen);
        const ref = listenTrackRef(listen, username);
        return (
          <div className="-mr-1 flex shrink-0 items-center">
            <LoveButton recordingMbid={ref.recordingMbid} trackName={ref.trackName} />
            <TrackActionsMenu
              track={ref}
              viewer={viewer}
              loveShown
              onEdit={() => setEditing(key)}
              onHide={() => setHiddenKey(key, true)}
              onRestore={() => setHiddenKey(key, false)}
            />
          </div>
        );
      }}
      renderAfter={(listen) => {
        if (!viewer || editing !== listenRowKey(listen)) return null;
        return (
          <ListenEditForm
            listen={listen}
            timeZone={clockTimeZone}
            onClose={() => setEditing(null)}
            onSaved={(edit) => {
              // Show the correction at once; the next navigation
              // reconciles with the cached history.
              setListens((prev) =>
                prev.map((l) =>
                  l === listen ? editedListen(l, edit) : l,
                ),
              );
              setEditing(null);
            }}
          />
        );
      }}
    />
  );
}
