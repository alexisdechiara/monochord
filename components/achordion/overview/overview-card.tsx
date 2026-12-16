import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

/**
 * Card shell of the overview and stats pages: a titled section whose
 * heading level follows the page (h1 profile name → h2 card).
 */
export function OverviewCard({
  id,
  title,
  subtitle,
  action,
  share,
  children,
  className,
}: {
  id: string;
  title: ReactNode;
  subtitle?: ReactNode;
  action?: ReactNode;
  /** Share button: stays next to the title on every width. */
  share?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section
      id={id}
      aria-labelledby={`${id}-title`}
      className={cn(
        "border-border/60 bg-card flex min-w-0 flex-col overflow-hidden rounded-xl border p-4 sm:p-5",
        className,
      )}
    >
      <div className="mb-4 flex flex-col items-start gap-2 sm:flex-row sm:justify-between sm:gap-3">
        <div className="flex w-full min-w-0 items-start gap-2 sm:w-auto sm:flex-1">
          <div className="min-w-0 flex-1">
            <h2 id={`${id}-title`} className="text-[15px] leading-5 font-semibold">
              {title}
            </h2>
            {subtitle && (
              <p className="text-muted-foreground mt-0.5 text-xs leading-4">{subtitle}</p>
            )}
          </div>
          {share}
        </div>
        {action}
      </div>
      <div className="flex min-w-0 flex-1 flex-col">{children}</div>
    </section>
  );
}

/** Body shown in a history-based card while the history is empty. */
export function CardNotice({ children }: { children: ReactNode }) {
  return (
    <p
      role="status"
      className="border-border/60 bg-muted/30 text-muted-foreground flex flex-1 items-center justify-center rounded-lg border border-dashed px-4 py-8 text-center text-xs leading-5"
    >
      {children}
    </p>
  );
}
