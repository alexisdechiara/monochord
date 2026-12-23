import { Skeleton } from "@/components/ui/skeleton";
import { PageShell } from "@/components/achordion/page-shell";

/**
 * Loading skeleton of the profile pages that don't define their own. The
 * header and its tabs are in the layout, already painted: only the body.
 */
export default function Loading() {
  return (
    <PageShell>
      <div className="pt-8">
        {/* Body — generic two-column placeholder. */}
        <div className="grid grid-cols-1 gap-10 lg:grid-cols-[minmax(0,1fr)_280px]">
          <div className="min-w-0 space-y-8">
            <Skeleton className="aspect-[4/1] w-full rounded-2xl" />
            <ul className="border-border/60 divide-border/60 divide-y rounded-xl border px-4">
              {Array.from({ length: 8 }).map((_, i) => (
                <li key={i} className="flex items-center gap-3 py-3">
                  <Skeleton className="size-12 rounded-md" />
                  <div className="flex-1 space-y-1.5">
                    <Skeleton className="h-4 w-2/3" />
                    <Skeleton className="h-3 w-1/2" />
                  </div>
                  <Skeleton className="h-3 w-12" />
                </li>
              ))}
            </ul>
          </div>
          <aside className="space-y-6">
            {Array.from({ length: 3 }).map((_, i) => (
              <div key={i} className="space-y-2">
                <Skeleton className="h-3 w-24" />
                <Skeleton className="h-32 w-full rounded-xl" />
              </div>
            ))}
          </aside>
        </div>
      </div>
    </PageShell>
  );
}
