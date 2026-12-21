"use client";

import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { usePathname, useRouter } from "next/navigation";
import { AlertCircle } from "lucide-react";
import { useTranslations } from "next-intl";
import { Skeleton } from "@/components/ui/skeleton";
import { commonReason, type ListenBrainzErrorKey } from "@/lib/upstream-error";
import type { UpstreamReason } from "@/lib/upstream-notice";
import { StatRetryButton } from "./stat-retry-button";
import { UpstreamDetailsButton } from "./upstream-details-button";
import { upstreamBannerShown } from "./upstream-details";
import { cn } from "@/lib/utils";

/**
 * While the banner is up, the page asks again by itself after these
 * waits, then leaves it to "Retry". The server's own pause after
 * repeated failures still applies, so this adds no load on a
 * ListenBrainz that is down.
 */
const AUTO_RETRY_MS = [30_000, 60_000, 120_000];

type Register = (reason: ListenBrainzErrorKey) => () => void;
const ScopeContext = createContext<Register | null>(null);

/**
 * When ListenBrainz is down, every card of the page would show the same
 * error and its own retry button. Inside this scope the cards dim to a
 * placeholder and the page shows one banner instead: the reason in
 * plain words, "See more" (the status dialog) and one "Retry".
 */
export function StatErrorScope({ children }: { children: ReactNode }) {
  // One entry per card that failed, with why.
  const [reasons, setReasons] = useState<readonly ListenBrainzErrorKey[]>([]);
  const register = useCallback<Register>((reason) => {
    setReasons((list) => [...list, reason]);
    return () =>
      setReasons((list) => {
        const i = list.indexOf(reason);
        return i < 0 ? list : [...list.slice(0, i), ...list.slice(i + 1)];
      });
  }, []);
  useAutoRetry(reasons.length > 0);
  return (
    <ScopeContext.Provider value={register}>
      {reasons.length > 0 && <StatErrorBanner reason={commonReason(reasons) ?? "mixed"} />}
      {children}
    </ScopeContext.Provider>
  );
}

/** Refreshes the page's data while `failing`, a few times per page, only when the tab is looked at. */
function useAutoRetry(failing: boolean) {
  const router = useRouter();
  const pathname = usePathname();
  const tries = useRef({ pathname, count: 0 });
  useEffect(() => {
    if (tries.current.pathname !== pathname) tries.current = { pathname, count: 0 };
    if (!failing) return;
    let timer: number | undefined;
    const plan = () => {
      const wait = AUTO_RETRY_MS[tries.current.count];
      if (wait === undefined) return;
      timer = window.setTimeout(() => {
        // A hidden tab doesn't use up a try: it asks again once looked at.
        if (document.visibilityState === "visible") {
          tries.current.count++;
          router.refresh();
        }
        plan();
      }, wait);
    };
    plan();
    return () => window.clearTimeout(timer);
  }, [failing, pathname, router]);
}

function StatErrorBanner({ reason }: { reason: UpstreamReason }) {
  const t = useTranslations("StatState");
  const tUpstream = useTranslations("Upstream");
  // While this is on screen, no notification repeats it.
  useEffect(() => upstreamBannerShown(), []);
  return (
    <div className="mx-auto max-w-(--page-max) px-4 pt-4 sm:px-6">
      <div
        role="alert"
        className="border-destructive/30 bg-destructive/5 flex flex-col gap-3 rounded-xl border p-4 sm:flex-row sm:items-center"
      >
        <AlertCircle className="text-destructive size-5 shrink-0" aria-hidden />
        <div className="min-w-0 flex-1">
          <p className="text-sm font-medium">{tUpstream(`reasons.${reason}.title`)}</p>
          <p className="text-muted-foreground text-xs leading-5">
            {tUpstream(`reasons.${reason}.body`)} {t("bannerBody")}
          </p>
        </div>
        <div className="flex shrink-0 flex-wrap gap-2">
          <UpstreamDetailsButton />
          <StatRetryButton />
        </div>
      </div>
    </div>
  );
}

/**
 * Error body of one card, for a call to ListenBrainz that failed for
 * `reason`. Inside a `StatErrorScope`: a dimmed placeholder that
 * registers with the page banner. Elsewhere: the reason, "See more"
 * and its own retry button.
 */
export function StatErrorNotice({
  reason,
  className,
}: {
  reason: ListenBrainzErrorKey;
  className?: string;
}) {
  const t = useTranslations("StatState");
  const tErrors = useTranslations("Errors");
  const register = useContext(ScopeContext);
  useEffect(() => (register ? register(reason) : undefined), [register, reason]);
  if (register) {
    return (
      <div className={cn("space-y-3", className)}>
        <div className="space-y-2 opacity-40" aria-hidden>
          <Skeleton className="h-4 w-3/4 animate-none" />
          <Skeleton className="h-4 w-1/2 animate-none" />
          <Skeleton className="h-4 w-2/3 animate-none" />
        </div>
        <p className="text-muted-foreground text-xs">{t("unavailable")}</p>
      </div>
    );
  }
  return (
    <div
      role="alert"
      className={cn(
        "border-border/60 bg-muted/30 flex flex-col items-center justify-center gap-2 rounded-xl border border-dashed px-6 py-10 text-center",
        className,
      )}
    >
      <AlertCircle className="text-muted-foreground size-5" aria-hidden />
      <p className="text-sm font-medium">{t("errorTitle")}</p>
      <p className="text-muted-foreground max-w-sm text-xs leading-5">{tErrors(reason)}</p>
      <div className="mt-2 flex flex-wrap justify-center gap-2">
        <UpstreamDetailsButton />
        <StatRetryButton />
      </div>
    </div>
  );
}
