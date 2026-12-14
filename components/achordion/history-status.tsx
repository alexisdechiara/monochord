import { useTranslations } from "next-intl";
import type { HistoryStatus } from "@/lib/listen-history";
import { cn } from "@/lib/utils";
import { RelativeTime } from "@/components/achordion/relative-time";

/**
 * One line telling visitors how complete and fresh the cached listening
 * history is (`lib/listen-history.ts`). Pages computing their own stats
 * from the history show it under those stats.
 */
export function HistoryStatusNote({
  status,
  className,
}: {
  status: HistoryStatus;
  className?: string;
}) {
  const t = useTranslations("History");
  const text =
    status.state === "empty"
      ? t("empty")
      : status.state === "building"
        ? t("building", { count: status.count })
        : status.syncedAt !== null
          ? t.rich("synced", {
              time: () => <RelativeTime value={Math.floor(status.syncedAt! / 1000)} asTime />,
            })
          : null;
  if (!text) return null;
  return (
    <p role="status" className={cn("text-muted-foreground text-xs", className)}>
      {text}
    </p>
  );
}
