"use client";

import { useState } from "react";
import { Heart, MoreVertical, Trash2 } from "lucide-react";
import { toast } from "sonner";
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
import {
  deleteListenAction,
  feedbackTrackAction,
} from "@/app/(app)/track/actions";
import { useLoved } from "./loved-tracks-provider";
import { ConfirmDialog } from "./track-actions/confirm-dialog";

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
 * and delete for a real listen owned by the viewer.
 *
 * Returns `null` for signed-out viewers. The server actions re-check
 * who is calling; hiding the menu is only the visual half.
 */
export function TrackActionsMenu({
  track,
  viewer,
  onDeleted,
}: {
  track: TrackRef;
  viewer: { mbUsername: string } | null;
  /**
   * Fired after a successful Delete-listen call. Consumers (e.g.
   * `LiveScrobbleList`) use this to optimistically drop the row from
   * local state so it disappears without waiting for a re-fetch.
   */
  onDeleted?: () => void;
}) {
  const t = useTranslations("Actions");
  const [deleteOpen, setDeleteOpen] = useState(false);
  if (!viewer) return null;
  // Delete only makes sense for an actual listen owned by the viewer:
  // we need a recording_msid + listened_at to address the listen, and
  // the row's owner must be the signed-in user.
  const canDelete =
    !!track.listenedAt &&
    !!track.recordingMsid &&
    !!track.ownerUsername &&
    track.ownerUsername.toLowerCase() === viewer.mbUsername.toLowerCase();
  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger
          render={
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label={t("menuFor", { track: track.trackName })}
              className="text-muted-foreground/70 hover:text-foreground"
            >
              <MoreVertical className="size-4" />
            </Button>
          }
        />
        <DropdownMenuContent align="end" className="w-56">
          <DropdownMenuGroup>
            <LoveItem track={track} />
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
            const result = await deleteListenAction({
              recordingMsid: track.recordingMsid!,
              listenedAt: track.listenedAt!,
            });
            if (!result.ok) {
              toast.error(t(`errors.${result.error}`));
              return;
            }
            onDeleted?.();
            toast.success(t("deleted"));
          }}
        />
      ) : null}
    </>
  );
}

/**
 * Love / Unlove menu item.
 *
 * Optimistically flips the local loved-set, then calls the LB
 * feedback action. On failure, reverts the optimistic update and
 * surfaces the reason via a toast. On success, surfaces an Undo
 * affordance that re-fires the action with the previous score.
 *
 * Disabled when the row has no recording MBID, since LB feedback
 * is keyed on MBID. A tooltip explains why.
 */
function LoveItem({ track }: { track: TrackRef }) {
  const t = useTranslations("Actions");
  const { isLoved, setLoved } = useLoved();
  const mbid = track.recordingMbid ?? null;
  const loved = isLoved(mbid);
  const disabled = !mbid;

  async function fire(targetMbid: string, score: 0 | 1, prevScore: 0 | 1) {
    setLoved(targetMbid, score);
    const result = await feedbackTrackAction({
      recordingMbid: targetMbid,
      score,
    });
    if (!result.ok) {
      setLoved(targetMbid, prevScore);
      toast.error(t(`errors.${result.error}`));
      return;
    }
    toast.success(score ? t("loved") : t("unloved"), {
      action: {
        label: t("undo"),
        onClick: () => {
          // Re-fire with the previous score; this itself reverts on failure.
          void fire(targetMbid, prevScore, score);
        },
      },
    });
  }

  function handleClick() {
    if (!mbid) return;
    const nextScore: 0 | 1 = loved ? 0 : 1;
    const prevScore: 0 | 1 = loved ? 1 : 0;
    void fire(mbid, nextScore, prevScore);
  }

  const item = (
    <DropdownMenuItem
      disabled={disabled}
      onClick={disabled ? undefined : handleClick}
    >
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
