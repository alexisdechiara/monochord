"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { Check, CircleAlert, CircleCheck, Copy, RotateCw, TriangleAlert } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { RelativeTime } from "@/components/achordion/relative-time";
import { cn } from "@/lib/utils";
import { reasonForKind } from "@/lib/upstream-error";
import { RECENT_FAILURE_MS, type UpstreamState } from "@/lib/upstream-journal";
import {
  groupFailures,
  statusAsText,
  type FailureGroup,
  type UpstreamStatusPayload,
} from "@/lib/upstream-status-payload";
import {
  fetchUpstreamStatus,
  setUpstreamDetailsOpen,
  useUpstreamDetailsOpen,
} from "./upstream-details";
import { PendingActions } from "./pending-actions";

/**
 * "See more": what the calls to ListenBrainz ran into over the last
 * hour. Mounted once in the app layout and opened from anywhere with
 * `openUpstreamDetails()` (page banner, notification, error page).
 *
 * Everyone sees the state and the reason of each failure in plain
 * words. The technical lines (endpoint, error code, message) only come
 * from the server for the signed-in owner, who can also copy them.
 * On phones the panel sits at the bottom of the screen, like the share
 * panel.
 */
export function UpstreamStatusDialog() {
  const open = useUpstreamDetailsOpen();
  const t = useTranslations("Upstream");
  return (
    <Dialog open={open} onOpenChange={setUpstreamDetailsOpen}>
      <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-lg max-sm:top-auto max-sm:bottom-0 max-sm:max-w-none max-sm:translate-y-0 max-sm:rounded-b-none max-sm:pb-[max(1rem,env(safe-area-inset-bottom))]">
        <DialogHeader className="pr-8">
          <DialogTitle>{t("dialog.title")}</DialogTitle>
          <DialogDescription>{t("dialog.description")}</DialogDescription>
        </DialogHeader>
        <StatusBody />
      </DialogContent>
    </Dialog>
  );
}

const REFRESH_MS = 20_000;
/** The service's state, or "it answers, but refused something we asked". */
type ShownState = UpstreamState | "refused";
const STATE_ICONS: Record<ShownState, { icon: typeof CircleCheck; className: string }> = {
  ok: { icon: CircleCheck, className: "text-primary" },
  refused: { icon: TriangleAlert, className: "text-muted-foreground" },
  unstable: { icon: TriangleAlert, className: "text-muted-foreground" },
  down: { icon: CircleAlert, className: "text-destructive" },
};

function shownState({ now, listenbrainz: view }: UpstreamStatusPayload): ShownState {
  const refused = view.failures.some((f) => f.kind === "rejected" && now - f.at < RECENT_FAILURE_MS);
  return view.state === "ok" && refused ? "refused" : view.state;
}

/** Only mounted while the dialog is open: that is when the status is read. */
function StatusBody() {
  const t = useTranslations("Upstream");
  const tCommon = useTranslations("Common");
  const router = useRouter();
  const query = useQuery({
    queryKey: ["upstream-status"],
    queryFn: ({ signal }) => fetchUpstreamStatus(signal),
    // Always the current state: nothing kept from the last time it was open.
    staleTime: 0,
    gcTime: 0,
    retry: false,
    refetchInterval: REFRESH_MS,
  });
  const [retrying, setRetrying] = useState(false);
  const timer = useRef<number | null>(null);
  useEffect(
    () => () => {
      if (timer.current !== null) window.clearTimeout(timer.current);
    },
    [],
  );

  function retry() {
    // The status only changes when ListenBrainz is called: render the
    // page again (its cards ask again), then read what came of it.
    setRetrying(true);
    router.refresh();
    if (timer.current !== null) window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => {
      void query.refetch().finally(() => setRetrying(false));
    }, 2_500);
  }

  if (query.isPending) {
    return (
      <div className="space-y-3" role="status" aria-label={t("dialog.loading")}>
        <Skeleton className="h-10 w-full" />
        <Skeleton className="h-20 w-full" />
      </div>
    );
  }
  if (query.isError || !query.data) {
    return (
      <div className="space-y-3">
        <p role="alert" className="text-muted-foreground text-sm">
          {t("dialog.loadError")}
        </p>
        <Button variant="outline" className="pointer-coarse:h-11" onClick={() => void query.refetch()}>
          <RotateCw className={query.isFetching ? "animate-spin" : undefined} aria-hidden />
          {tCommon("retry")}
        </Button>
      </div>
    );
  }

  const payload = query.data;
  const view = payload.listenbrainz;
  const state = shownState(payload);
  const StateIcon = STATE_ICONS[state].icon;

  return (
    <div className="min-w-0 space-y-4">
      <div className="flex items-start gap-3">
        <StateIcon className={cn("mt-0.5 size-5 shrink-0", STATE_ICONS[state].className)} aria-hidden />
        <div className="min-w-0 space-y-1">
          <p className="text-sm font-medium">{t(`dialog.state.${state}`)}</p>
          <p className="text-muted-foreground text-xs leading-5">
            {view.lastSuccessAt === null
              ? t("dialog.noSuccess")
              : t.rich("dialog.lastSuccess", {
                  time: () => <RelativeTime value={Math.floor(view.lastSuccessAt! / 1000)} asTime />,
                })}
          </p>
          {view.skipped > 0 && (
            <p className="text-muted-foreground text-xs leading-5">
              {t("dialog.paused", { count: view.skipped })}
            </p>
          )}
          {view.state !== "ok" && (
            <p className="text-muted-foreground text-xs leading-5">{t("dialog.meanwhile")}</p>
          )}
        </div>
      </div>

      {!!payload.pending?.length && (
        <PendingActions pending={payload.pending} onChange={() => query.refetch()} />
      )}

      <section aria-labelledby="upstream-failures" className="min-w-0 space-y-2">
        <h3 id="upstream-failures" className="text-muted-foreground text-xs font-medium tracking-wide uppercase">
          {t("dialog.listTitle")}
        </h3>
        {view.failures.length === 0 ? (
          <p className="text-muted-foreground text-sm">{t("dialog.empty")}</p>
        ) : (
          <ul className="space-y-2">
            {groupFailures(view.failures).map((group) => (
              <FailureItem key={`${group.kind}|${group.status}`} group={group} />
            ))}
          </ul>
        )}
        {!view.detailed && view.failures.length > 0 && (
          <p className="text-muted-foreground text-xs leading-5">{t("dialog.ownerOnly")}</p>
        )}
      </section>

      <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
        {view.detailed && view.failures.length > 0 && <CopyDetails payload={payload} />}
        <Button variant="outline" className="pointer-coarse:h-11" disabled={retrying} onClick={retry}>
          <RotateCw className={retrying ? "animate-spin" : undefined} aria-hidden />
          {tCommon("retry")}
        </Button>
      </div>
    </div>
  );
}

function FailureItem({ group }: { group: FailureGroup }) {
  const t = useTranslations("Upstream");
  const reason = reasonForKind(group.kind);
  // "HTTP 200 but a web page" is unreadable, not "error 200".
  const showStatus = group.status !== null && group.status >= 400;
  return (
    <li className="border-border/60 min-w-0 rounded-lg border p-3">
      <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
        <p className="min-w-0 text-sm font-medium">{t(`reasons.${reason}.title`)}</p>
        {showStatus && (
          <span className="bg-muted text-muted-foreground rounded px-1.5 py-0.5 text-xs tabular-nums">
            {t("dialog.status", { status: group.status! })}
          </span>
        )}
      </div>
      <p className="text-muted-foreground mt-1 text-xs leading-5">{t(`reasons.${reason}.body`)}</p>
      <p className="text-muted-foreground mt-1 text-xs tabular-nums">
        {t("dialog.occurrences", { count: group.count })}
        {" · "}
        {t.rich("dialog.last", {
          time: () => <RelativeTime value={Math.floor(group.at / 1000)} asTime />,
        })}
      </p>
      {group.calls.length > 0 && (
        <div className="bg-muted/50 mt-2 min-w-0 rounded-md p-2">
          <p className="text-muted-foreground text-xs font-medium">{t("dialog.technical")}</p>
          <ul className="divide-border/60 mt-1 divide-y font-mono text-xs leading-5 break-words">
            {group.calls.map((call) => (
              <li key={`${call.endpoint}|${call.code}`} className="min-w-0 py-1.5 first:pt-0 last:pb-0">
                <p>{call.endpoint}</p>
                <p className="text-muted-foreground">
                  {[
                    call.code,
                    t("dialog.occurrences", { count: call.count }),
                    t("dialog.attempts", { count: call.attempts }),
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </p>
                <p>{call.detail}</p>
              </li>
            ))}
          </ul>
        </div>
      )}
    </li>
  );
}

const COPIED_MS = 2_600;

function CopyDetails({ payload }: { payload: UpstreamStatusPayload }) {
  const t = useTranslations("Upstream");
  const [copied, setCopied] = useState(false);
  const timer = useRef<number | null>(null);
  useEffect(
    () => () => {
      if (timer.current !== null) window.clearTimeout(timer.current);
    },
    [],
  );
  async function copy() {
    try {
      await navigator.clipboard.writeText(statusAsText(payload));
    } catch {
      return; // No clipboard access (insecure context, refused): the lines stay readable above.
    }
    setCopied(true);
    if (timer.current !== null) window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setCopied(false), COPIED_MS);
  }
  return (
    <Button variant="ghost" className="pointer-coarse:h-11" onClick={() => void copy()}>
      {copied ? <Check aria-hidden /> : <Copy aria-hidden />}
      <span aria-live="polite">{copied ? t("dialog.copied") : t("dialog.copy")}</span>
    </Button>
  );
}
