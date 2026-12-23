"use client";

import { Heart } from "lucide-react";
import { toast } from "sonner";
import { useTranslations } from "next-intl";
import { feedbackTrackAction } from "@/app/(app)/track/actions";
import { cn } from "@/lib/utils";
import { useLoved } from "./loved-tracks-provider";
import { useUpstreamToasts } from "./upstream-details";

type RecordingIds = {
  recordingMbid?: string | null;
  /** Names the track for ListenBrainz when it has no MBID. */
  recordingMsid?: string | null;
};

/**
 * Love / unlove a recording: flips the shared loved-set at once, then
 * calls ListenBrainz; reverts and shows the error on failure (with
 * the reason and "See more" when ListenBrainz is what failed), and
 * offers an undo on success. When ListenBrainz isn't answering the
 * heart stays as clicked: the server keeps the change and sends it. Shared by the one-click heart and the
 * ⋮ menu item.
 */
export function useLoveToggle({ recordingMbid, recordingMsid }: RecordingIds) {
  const t = useTranslations("Actions");
  const { isLoved, setLoved } = useLoved();
  const upstream = useUpstreamToasts();
  // A love known by its MSID only can only be taken back by that MSID.
  const byMsid = !recordingMbid || isLoved(recordingMsid);
  const id = (byMsid ? recordingMsid : recordingMbid) ?? null;
  const loved = isLoved(id);

  async function fire(target: string, score: 0 | 1, prevScore: 0 | 1) {
    setLoved(target, score);
    const result = await feedbackTrackAction({
      recordingMbid: target === recordingMsid ? null : target,
      recordingMsid,
      score,
    });
    if (!result.ok) {
      setLoved(target, prevScore);
      if (result.upstream) upstream.actionFailed(result.upstream);
      else toast.error(t(`errors.${result.error}`));
      return;
    }
    if (result.kept) {
      upstream.actionKept(result.kept);
      return;
    }
    toast.success(score ? t("loved") : t("unloved"), {
      action: {
        label: t("undo"),
        // Re-fire with the previous score; this itself reverts on failure.
        onClick: () => void fire(target, prevScore, score),
      },
    });
  }

  function toggle() {
    if (!id) return;
    void fire(id, loved ? 0 : 1, loved ? 1 : 0);
  }

  return { id, loved, toggle };
}

/**
 * One-click heart on a listen row (owner only: the caller gates it).
 * Disabled, with the reason as its label, when the listen has no
 * recording MBID nor MSID, since ListenBrainz keys loves on them.
 */
export function LoveButton({
  recordingMbid,
  recordingMsid,
  trackName,
  className,
}: RecordingIds & {
  trackName: string;
  className?: string;
}) {
  const t = useTranslations("Actions");
  const { id, loved, toggle } = useLoveToggle({ recordingMbid, recordingMsid });
  const label = id ? t("loveButton", { track: trackName }) : t("noMbid");
  return (
    <button
      type="button"
      onClick={toggle}
      disabled={!id}
      aria-pressed={id ? loved : undefined}
      aria-label={label}
      title={label}
      className={cn(
        "text-muted-foreground/70 hover:text-foreground focus-visible:ring-ring inline-grid size-8 shrink-0 place-items-center rounded-md outline-none focus-visible:ring-2 disabled:opacity-40 pointer-coarse:size-11",
        loved && "text-rose-500 hover:text-rose-600",
        className,
      )}
    >
      <Heart className="size-4" fill={loved ? "currentColor" : "none"} aria-hidden />
    </button>
  );
}
