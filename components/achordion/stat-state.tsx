import type { ReactNode } from "react";
import { Hourglass, Inbox } from "lucide-react";
import { useTranslations } from "next-intl";
import type { StatResult } from "@/lib/stat-result";
import { cn } from "@/lib/utils";
import { RelativeTime } from "@/components/achordion/relative-time";
import { StatErrorNotice } from "@/components/achordion/stat-error-scope";

/**
 * Renders one statistics card from a `StatResult`: the data with a
 * "computed X ago" line, or a state that says why there's no data
 * (ListenBrainz still computing, nothing for the period, outage with
 * a retry). Never an unexplained empty chart.
 */
export function StatState<T>({
  result,
  children,
  className,
  showFreshness = true,
}: {
  result: StatResult<T>;
  children: (data: T) => ReactNode;
  className?: string;
  showFreshness?: boolean;
}) {
  if (result.status === "ok") {
    return (
      <div className={cn("min-w-0", className)}>
        {children(result.data)}
        {showFreshness && result.lastUpdated !== null && (
          <StatFreshness lastUpdated={result.lastUpdated} className="mt-2" />
        )}
      </div>
    );
  }
  return <StatNotice result={result} className={className} />;
}

function StatNotice({
  result,
  className,
}: {
  result: Exclude<StatResult<unknown>, { status: "ok" }>;
  className?: string;
}) {
  const t = useTranslations("StatState");
  const tErrors = useTranslations("Errors");
  if (result.status === "error") {
    return <StatErrorNotice body={tErrors(result.error)} className={className} />;
  }
  const { icon, title, body } =
    result.status === "pending"
      ? { icon: Hourglass, title: t("pendingTitle"), body: t("pendingBody") }
      : { icon: Inbox, title: t("noneTitle"), body: t("noneBody") };
  const Icon = icon;
  return (
    <div
      role="status"
      className={cn(
        "border-border/60 bg-muted/30 flex flex-col items-center justify-center gap-2 rounded-xl border border-dashed px-6 py-10 text-center",
        className,
      )}
    >
      <Icon className="text-muted-foreground size-5" aria-hidden />
      <p className="text-sm font-medium">{title}</p>
      <p className="text-muted-foreground max-w-sm text-xs leading-5">{body}</p>
    </div>
  );
}

/** "Stats computed 3 h ago", from ListenBrainz's `last_updated`. */
export function StatFreshness({
  lastUpdated,
  className,
}: {
  lastUpdated: number;
  className?: string;
}) {
  const t = useTranslations("StatState");
  return (
    <p className={cn("text-muted-foreground text-xs", className)}>
      {t.rich("freshness", {
        time: () => <RelativeTime value={lastUpdated} asTime />,
      })}
    </p>
  );
}
