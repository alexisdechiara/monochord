"use client";

import { toast } from "sonner";
import { deleteListenAction } from "@/app/(app)/track/actions";
import type { ListenBrainzErrorKey } from "@/lib/upstream-error";

/** How long the owner has to undo a deletion. */
export const UNDO_DELETE_MS = 8_000;

/**
 * Delete a listen with an undo window. ListenBrainz deletions can't be
 * reverted, so nothing is sent until the window closes: the row is
 * hidden at once (`hide`), a toast offers "Undo" for 8 s (`restore`),
 * and only then is the delete sent. If it fails the row comes back,
 * with the reason when ListenBrainz is what failed (`onUpstreamFailure`).
 *
 * The timer lives outside React so it survives the row unmounting.
 * Closing or reloading the tab inside the window cancels the delete
 * (nothing is sent): losing a delete is safer than a delete the owner
 * couldn't undo.
 */
export function deleteWithUndo({
  recordingMsid,
  listenedAt,
  hide,
  restore,
  labels,
  onDeleted,
  onUpstreamFailure,
}: {
  recordingMsid: string;
  listenedAt: number;
  hide: () => void;
  restore: () => void;
  labels: { deleted: string; undo: string; error: (code: string) => string };
  onDeleted?: () => void;
  /** ListenBrainz didn't take the delete: say why (replaces the generic error). */
  onUpstreamFailure?: (reason: ListenBrainzErrorKey) => void;
}) {
  let canceled = false;
  hide();
  const id = toast(labels.deleted, {
    duration: UNDO_DELETE_MS,
    action: {
      label: labels.undo,
      onClick: () => {
        canceled = true;
        window.clearTimeout(timer);
        restore();
      },
    },
  });
  const timer = window.setTimeout(async () => {
    if (canceled) return;
    toast.dismiss(id);
    const result = await deleteListenAction({ recordingMsid, listenedAt });
    if (!result.ok) {
      restore();
      if (result.upstream && onUpstreamFailure) onUpstreamFailure(result.upstream);
      else toast.error(labels.error(result.error));
      return;
    }
    onDeleted?.();
  }, UNDO_DELETE_MS);
}
