import { cn } from "@/lib/utils";

/**
 * Two values on one track, joined by a line: "before" as a hollow dot,
 * "after" as a filled one. Decorative (`aria-hidden`): the caller writes
 * the numbers next to it.
 */
export function Dumbbell({
  before,
  after,
  max,
  className,
}: {
  before: number;
  after: number;
  max: number;
  className?: string;
}) {
  const scale = max > 0 ? max : Math.max(before, after, 1);
  const pct = (v: number) => `${Math.min(100, Math.max(0, (v / scale) * 100))}%`;
  const lo = Math.min(before, after);
  const hi = Math.max(before, after);
  return (
    <span aria-hidden data-slot="dumbbell" className={cn("relative block h-3 w-20", className)}>
      <span className="bg-muted absolute inset-x-0 top-1/2 h-px -translate-y-1/2" />
      <span
        className="bg-primary/50 absolute top-1/2 h-0.5 -translate-y-1/2"
        style={{ left: pct(lo), width: `calc(${pct(hi)} - ${pct(lo)})` }}
      />
      <span
        className="border-muted-foreground bg-background absolute top-1/2 size-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2"
        style={{ left: pct(before) }}
      />
      <span
        className="bg-primary absolute top-1/2 size-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full"
        style={{ left: pct(after) }}
      />
    </span>
  );
}
