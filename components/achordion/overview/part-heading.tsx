import type { ReactNode } from "react";

/** Opens a part of the overview ("Your year", "All time"): a rule, a title, its figures. */
export function PartHeading({ id, title, children }: { id: string; title: string; children?: ReactNode }) {
  return (
    <div id={id} className="border-foreground mt-4 flex flex-wrap items-baseline gap-x-3 gap-y-1 border-t pt-5 pb-1 sm:mt-6">
      <h2 className="text-2xl leading-8 font-semibold tracking-tight">{title}</h2>
      {children && <p className="text-muted-foreground text-sm">{children}</p>}
    </div>
  );
}
