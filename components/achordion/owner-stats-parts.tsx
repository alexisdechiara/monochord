import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

/** One figure of a "You and …" card. Goes in a `<dl>`. */
export function OwnerKpi({ label, value, hint }: { label: string; value: ReactNode; hint?: ReactNode }) {
  return (
    <div className="bg-muted/40 min-w-0 rounded-lg p-3">
      <dt className="text-muted-foreground text-xs leading-snug text-pretty">{label}</dt>
      <dd className="mt-0.5 text-lg leading-tight font-semibold whitespace-nowrap tabular-nums">{value}</dd>
      {hint && <dd className="text-muted-foreground text-xs leading-snug text-pretty">{hint}</dd>}
    </div>
  );
}

export interface ListenBar {
  key: string;
  count: number;
  /** Tooltip, with its count. */
  title: string;
}

/**
 * Listens per month or per year. The last bar is the period in progress:
 * drawn lighter with a dashed edge, since it isn't over.
 */
export function ListenBars({
  bars,
  color,
  summary,
  from,
  to,
  className = "h-16",
}: {
  bars: ListenBar[];
  color: string;
  /** Read out in place of the drawing. */
  summary: string;
  from: string;
  to: string;
  /** Height of the drawing. */
  className?: string;
}) {
  const max = Math.max(1, ...bars.map((b) => b.count));
  return (
    <>
      <div role="img" aria-label={summary} className={cn("flex items-end gap-1", className)}>
        {bars.map((b, i) => {
          const ongoing = i === bars.length - 1 && b.count > 0;
          return (
            <div key={b.key} className="flex h-full min-w-0 flex-1 flex-col justify-end" title={b.title}>
              <div
                className={ongoing ? "w-full rounded-sm border border-dashed" : "w-full rounded-sm"}
                style={{
                  height: b.count ? `${Math.max(6, (b.count / max) * 100)}%` : "2px",
                  backgroundColor: b.count ? (ongoing ? `color-mix(in oklab, ${color} 35%, transparent)` : color) : "var(--border)",
                  borderColor: ongoing ? color : undefined,
                }}
              />
            </div>
          );
        })}
      </div>
      <div className="text-muted-foreground mt-1 flex justify-between text-xs">
        <span>{from}</span>
        <span>{to}</span>
      </div>
    </>
  );
}
