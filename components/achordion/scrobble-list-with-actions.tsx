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
 * List of listens with the owner's controls on each row: a one-click
 * heart, and a ⋮ menu to edit or delete (8 s undo). No polling of its
 * own: `/listens` is paginated and replacing the list mid-page would
 * lose the reader's place. `<LiveScrobbleList>` feeds it fresh listens.
 *
 * `useSession()` lives here (not in the parent) so the server render
 * is identical for every visitor and never contains write controls.
 */
export function ScrobbleListWithActions({
  username,
  listens,
  clockTimeZone,
  bare,
}: {
  username: string;
  listens: Listen[];
  clockTimeZone?: string;
  bare?: boolean;
}) {
  // By row key: corrections shown at once, and rows hidden during the
  // undo window. Both hold when `listens` is refreshed.
  const [edits, setEdits] = useState<Map<string, Listen>>(() => new Map());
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
      listens={listens
        .filter((l) => !hidden.has(listenRowKey(l)))
        .map((l) => edits.get(listenRowKey(l)) ?? l)}
      clockTimeZone={clockTimeZone}
      bare={bare}
      rowKey={(listen) => listenRowKey(listen)}
      renderTrailing={(listen) => {
        if (!viewer) return null;
        const key = listenRowKey(listen);
        const ref = listenTrackRef(listen, username);
        return (
          <div className="-mr-1 flex shrink-0 items-center">
            <LoveButton
              recordingMbid={ref.recordingMbid}
              recordingMsid={ref.recordingMsid}
              trackName={ref.trackName}
            />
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
              setEdits((prev) => new Map(prev).set(listenRowKey(listen), editedListen(listen, edit)));
              setEditing(null);
            }}
          />
        );
      }}
    />
  );
}
