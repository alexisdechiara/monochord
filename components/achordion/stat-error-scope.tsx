"use client";

import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";
import { AlertCircle } from "lucide-react";
import { useTranslations } from "next-intl";
import { Skeleton } from "@/components/ui/skeleton";
import { StatRetryButton } from "./stat-retry-button";
import { cn } from "@/lib/utils";

type Register = () => () => void;
const ScopeContext = createContext<Register | null>(null);

/**
 * When ListenBrainz is down, every card of the page would show the same
 * error and its own retry button. Inside this scope the cards dim to a
 * placeholder and the page shows one banner with one "Retry" instead.
 */
export function StatErrorScope({ children }: { children: ReactNode }) {
  const [count, setCount] = useState(0);
  const register = useCallback<Register>(() => {
    setCount((n) => n + 1);
    return () => setCount((n) => n - 1);
  }, []);
  return (
    <ScopeContext.Provider value={register}>
      {count > 0 && <StatErrorBanner />}
      {children}
    </ScopeContext.Provider>
  );
}

function StatErrorBanner() {
  const t = useTranslations("StatState");
  return (
    <div className="mx-auto max-w-7xl px-4 pt-4 sm:px-6">
      <div
        role="alert"
        className="border-destructive/30 bg-destructive/5 flex flex-col gap-3 rounded-xl border p-4 sm:flex-row sm:items-center"
      >
        <AlertCircle className="text-destructive size-5 shrink-0" aria-hidden />
        <div className="min-w-0 flex-1">
          <p className="text-sm font-medium">{t("bannerTitle")}</p>
          <p className="text-muted-foreground text-xs leading-5">{t("bannerBody")}</p>
        </div>
        <StatRetryButton />
      </div>
    </div>
  );
}

/**
 * Error body of one card. Inside a `StatErrorScope`: a dimmed
 * placeholder that registers with the page banner. Elsewhere: the full
 * message with its own retry button.
 */
export function StatErrorNotice({ body, className }: { body: string; className?: string }) {
  const t = useTranslations("StatState");
  const register = useContext(ScopeContext);
  useEffect(() => (register ? register() : undefined), [register]);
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
      <p className="text-muted-foreground max-w-sm text-xs leading-5">{body}</p>
      <div className="mt-2">
        <StatRetryButton />
      </div>
    </div>
  );
}
