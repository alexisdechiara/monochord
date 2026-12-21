import { useFormatter } from "next-intl";

import { shares } from "@/lib/data-viz";
import { cn } from "@/lib/utils";

export type DistributionItem = {
  /** Stable key. */
  id: string;
  /** What the legend shows: plain text or an entity link. */
  label: React.ReactNode;
  value: number;
  /** Any CSS colour; defaults to the chart palette in order. */
  color?: string;
};

const PALETTE = ["var(--chart-1)", "var(--chart-2)", "var(--chart-3)", "var(--chart-4)", "var(--chart-5)"];

/**
 * One horizontal bar split into parts (genres, the top 10's share of all
 * listens), with a legend of percentages that add up to 100. The legend
 * carries the numbers; the bar is decorative.
 */
export function DistributionBar({
  items,
  legend = true,
  className,
}: {
  items: readonly DistributionItem[];
  legend?: boolean;
  className?: string;
}) {
  const format = useFormatter();
  const pct = shares(items.map((i) => i.value));
  const color = (i: number) => items[i].color ?? PALETTE[i % PALETTE.length];
  if (pct.every((p) => p === 0)) return null;

  return (
    <div data-slot="distribution-bar" className={cn("space-y-3", className)}>
      <div aria-hidden className="bg-muted flex h-2.5 w-full gap-0.5 overflow-hidden rounded-full">
        {items.map((item, i) =>
          pct[i] > 0 ? (
            <span key={item.id} className="h-full min-w-1" style={{ flexGrow: item.value, flexBasis: 0, background: color(i) }} />
          ) : null,
        )}
      </div>
      {legend ? (
        <ul className="grid grid-cols-1 gap-x-4 gap-y-1.5 text-sm sm:grid-cols-2">
          {items.map((item, i) => (
            <li key={item.id} className="flex min-w-0 items-center gap-2">
              <span aria-hidden className="size-2.5 shrink-0 rounded-full" style={{ background: color(i) }} />
              <span className="min-w-0 flex-1 truncate">{item.label}</span>
              <span className="text-muted-foreground shrink-0 tabular-nums">
                {format.number(pct[i] / 100, { style: "percent" })}
              </span>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
