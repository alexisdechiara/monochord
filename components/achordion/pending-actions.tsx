"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { toast } from "sonner";
import { useFormatter, useTranslations } from "next-intl";
import { Send } from "lucide-react";
import { cancelPendingAction, sendPendingAction } from "@/app/(app)/track/actions";
import { Button } from "@/components/ui/button";
import { RelativeTime } from "@/components/achordion/relative-time";
import { recordingHref } from "@/lib/entity-links";
import type { PendingActionView } from "@/lib/outbox-core";
import { restoreKeptRow } from "./deferred-delete";
import { useLoved } from "./loved-tracks-provider";
import { setUpstreamDetailsOpen } from "./upstream-details";

/**
 * The owner's changes that ListenBrainz hasn't taken yet, in the status
 * dialog: what they are, "send now" and "cancel". They leave by
 * themselves otherwise (`lib/outbox.ts`).
 */
export function PendingActions({
  pending,
  onChange,
}: {
  pending: PendingActionView[];
  /** Read the list again. */
  onChange: () => Promise<unknown>;
}) {
  const t = useTranslations("Upstream.pending");
  const tActions = useTranslations("Actions");
  const { setLoved } = useLoved();
  const [busy, startTransition] = useTransition();
  const [target, setTarget] = useState<number | "all" | null>(null);

  function sendNow() {
    setTarget("all");
    startTransition(async () => {
      const result = await sendPendingAction();
      if (!result.ok) toast.error(tActions(`errors.${result.error}`));
      await onChange();
    });
  }

  function cancel(item: PendingActionView) {
    setTarget(item.id);
    startTransition(async () => {
      const result = await cancelPendingAction(item.id);
      if (!result.ok) toast.error(tActions(`errors.${result.error}`));
      else if (item.what === "delete") restoreKeptRow(item.msid!, item.listenedAt!);
      else setLoved((item.mbid ?? item.msid)!, item.what === "love" ? 0 : 1);
      await onChange();
    });
  }

  return (
    <section aria-labelledby="upstream-pending" className="min-w-0 space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 id="upstream-pending" className="text-muted-foreground text-xs font-medium tracking-wide uppercase">
          {t("title", { count: pending.length })}
        </h3>
        <Button variant="outline" size="sm" className="pointer-coarse:h-11" disabled={busy} onClick={sendNow}>
          <Send className={busy && target === "all" ? "animate-pulse" : undefined} aria-hidden />
          {t("sendNow")}
        </Button>
      </div>
      <p className="text-muted-foreground text-xs leading-5">{t("body")}</p>
      <ul className="divide-border/60 border-border/60 divide-y rounded-lg border">
        {pending.map((item) => (
          <PendingItem key={item.id} item={item} disabled={busy} onCancel={() => cancel(item)} />
        ))}
      </ul>
    </section>
  );
}

function PendingItem({
  item,
  disabled,
  onCancel,
}: {
  item: PendingActionView;
  disabled: boolean;
  onCancel: () => void;
}) {
  const t = useTranslations("Upstream.pending");
  const format = useFormatter();
  const name = item.track ?? t("unknownTrack");
  return (
    <li className="flex min-w-0 items-center gap-3 px-3 py-2">
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm">
          {item.mbid || item.artist ? (
            <Link
              href={recordingHref({ mbid: item.mbid, artist: item.artist ?? "", title: name })}
              prefetch={false}
              className="font-medium hover:underline"
              onClick={() => setUpstreamDetailsOpen(false)}
            >
              {name}
            </Link>
          ) : (
            <span className="font-medium">{name}</span>
          )}
          {item.artist && <span className="text-muted-foreground"> · {item.artist}</span>}
        </p>
        <p className="text-muted-foreground text-xs leading-5">
          {item.what === "delete"
            ? t("what.delete", {
                date: format.dateTime(new Date(item.listenedAt! * 1000), {
                  dateStyle: "medium",
                  timeStyle: "short",
                }),
              })
            : t(`what.${item.what}`)}
          {" · "}
          {item.refused ? t("refused") : <RelativeTime value={Math.floor(item.createdAt / 1000)} asTime />}
        </p>
      </div>
      <Button
        variant="ghost"
        size="sm"
        className="pointer-coarse:h-11"
        disabled={disabled}
        aria-label={t("cancelFor", { track: name })}
        onClick={onCancel}
      >
        {t("cancel")}
      </Button>
    </li>
  );
}
