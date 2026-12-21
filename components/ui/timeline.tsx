import { cn } from "@/lib/utils";

export type TimelineEntry = {
  id: string;
  /** When: usually a `<time>` or `<RelativeTime>`, already formatted. */
  when: React.ReactNode;
  title: React.ReactNode;
  detail?: React.ReactNode;
  /** Optional picture (cover, avatar) shown at the start of the row. */
  media?: React.ReactNode;
  /** Draw this entry's dot filled, to mark the current / highlighted one. */
  current?: boolean;
};

/**
 * A vertical list of dated moments joined by a thin line: memories,
 * an artist's milestones with the owner. Semantic `<ol>`, oldest or newest
 * first as the caller orders it.
 */
export function Timeline({ entries, className }: { entries: readonly TimelineEntry[]; className?: string }) {
  if (entries.length === 0) return null;
  return (
    <ol data-slot="timeline" className={cn("relative", className)}>
      {entries.map((e, i) => (
        <li key={e.id} className="relative flex gap-3 pb-5 last:pb-0">
          <div aria-hidden className="relative flex w-3 shrink-0 justify-center">
            {i < entries.length - 1 ? <span className="bg-border absolute top-4 bottom-[-0.25rem] w-px" /> : null}
            <span
              className={cn(
                "mt-1.5 size-2.5 rounded-full border-2",
                e.current ? "border-primary bg-primary" : "border-muted-foreground/50 bg-background",
              )}
            />
          </div>
          {e.media ? <div className="shrink-0">{e.media}</div> : null}
          <div className="min-w-0 flex-1">
            <div className="text-muted-foreground text-xs">{e.when}</div>
            <div className="truncate text-sm font-medium">{e.title}</div>
            {e.detail ? <div className="text-muted-foreground mt-0.5 text-sm text-pretty">{e.detail}</div> : null}
          </div>
        </li>
      ))}
    </ol>
  );
}
