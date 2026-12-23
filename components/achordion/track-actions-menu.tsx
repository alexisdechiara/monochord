"use client";

import { useState } from "react";
import { Heart, MoreVertical, Pencil, Trash2 } from "lucide-react";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { ConfirmDialog } from "./track-actions/confirm-dialog";
import { LoveButton, useLoveToggle } from "./love-button";
import { deleteWithUndo } from "./deferred-delete";
import { useUpstreamToasts } from "./upstream-details";

export type TrackRef = {
  recordingMbid?: string | null;
  recordingMsid?: string | null;
  trackName: string;
  artistName: string;
  releaseMbid?: string | null;
  // Listen-specific (only when this row is a real listen):
  listenedAt?: number;
  ownerUsername?: string;
};

/**
 * Track-level actions menu (⋮ icon) anchored to a row: love / unlove,
 * and, for a real listen owned by the viewer, edit and delete (with an
 * 8 s undo window, see `deleteWithUndo`).
 *
 * With love / unlove as the only action, shows the heart itself instead
 * of a one-item menu (or nothing when the row already has its heart).
 *
 * Returns `null` for signed-out viewers. The server actions re-check
 * who is calling; hiding the menu is only the visual half.
 */
export function TrackActionsMenu({
  track,
  viewer,
  onHide,
  onRestore,
  onEdit,
  loveShown = false,
}: {
  track: TrackRef;
  viewer: { mbUsername: string } | null;
  /** Delete confirmed: drop the row now (the delete is sent 8 s later). */
  onHide?: () => void;
  /** Delete undone or refused by ListenBrainz: put the row back. */
  onRestore?: () => void;
  /** Open the edit form for this listen. Omitted where editing isn't offered. */
  onEdit?: () => void;
  /** The row already shows a one-click heart next to this menu. */
  loveShown?: boolean;
}) {
  const t = useTranslations("Actions");
  const upstream = useUpstreamToasts();
  const [deleteOpen, setDeleteOpen] = useState(false);
  if (!viewer) return null;
  // Delete / edit only make sense for an actual listen owned by the
  // viewer: we need a recording_msid + listened_at to address it.
  const canDelete =
    !!track.listenedAt &&
    !!track.recordingMsid &&
    !!track.ownerUsername &&
    track.ownerUsername.toLowerCase() === viewer.mbUsername.toLowerCase();
  if (!canDelete) {
    return loveShown ? null : (
      <LoveButton
        recordingMbid={track.recordingMbid}
        recordingMsid={track.recordingMsid}
        trackName={track.trackName}
      />
    );
  }
  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger
          render={
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label={t("menuFor", { track: track.trackName })}
              className="text-muted-foreground/70 hover:text-foreground pointer-coarse:size-11"
            >
              <MoreVertical className="size-4" />
            </Button>
          }
        />
        <DropdownMenuContent align="end" className="w-56">
          <DropdownMenuGroup>
            <LoveItem track={track} />
            {canDelete && onEdit ? (
              <DropdownMenuItem onClick={onEdit}>
                <Pencil />
                {t("edit")}
              </DropdownMenuItem>
            ) : null}
            {canDelete ? (
              <>
                <DropdownMenuSeparator />
                <DropdownMenuItem
                  variant="destructive"
                  onClick={() => setDeleteOpen(true)}
                >
                  <Trash2 />
                  {t("deleteItem")}
                </DropdownMenuItem>
              </>
            ) : null}
          </DropdownMenuGroup>
        </DropdownMenuContent>
      </DropdownMenu>
      {canDelete ? (
        <ConfirmDialog
          open={deleteOpen}
          onOpenChange={setDeleteOpen}
          title={t("deleteConfirmTitle")}
          body={t("deleteConfirmBody")}
          confirmLabel={t("confirm")}
          cancelLabel={t("cancel")}
          destructive
          onConfirm={async () => {
            deleteWithUndo({
              recordingMsid: track.recordingMsid!,
              listenedAt: track.listenedAt!,
              hide: () => onHide?.(),
              restore: () => onRestore?.(),
              labels: {
                deleted: t("deleted"),
                undo: t("undo"),
                error: (code) => t(`errors.${code}`),
              },
              onUpstreamFailure: upstream.actionFailed,
              onKept: upstream.actionKept,
            });
          }}
        />
      ) : null}
    </>
  );
}

/**
 * Love / Unlove menu item (same logic as the one-click heart).
 * Disabled when the row has no recording MBID nor MSID, since
 * ListenBrainz feedback is keyed on them. A tooltip explains why.
 */
function LoveItem({ track }: { track: TrackRef }) {
  const t = useTranslations("Actions");
  const { id, loved, toggle } = useLoveToggle(track);
  const disabled = !id;

  const item = (
    <DropdownMenuItem disabled={disabled} onClick={disabled ? undefined : toggle}>
      <Heart
        className={loved ? "text-rose-500" : ""}
        fill={loved ? "currentColor" : "none"}
      />
      {loved ? t("unlove") : t("love")}
    </DropdownMenuItem>
  );

  if (disabled) {
    return (
      <Tooltip>
        <TooltipTrigger asChild>
          <span>{item}</span>
        </TooltipTrigger>
        <TooltipContent side="left">
          {t("noMbid")}
        </TooltipContent>
      </Tooltip>
    );
  }
  return item;
}
