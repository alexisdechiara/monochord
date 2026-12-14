import Link from "next/link";
import { Suspense } from "react";
import { getRecentListens } from "@/lib/clients/listenbrainz";
import { LiveScrobbleList } from "@/components/achordion/live-scrobble-list";
import { PageShell } from "@/components/achordion/page-shell";
import { EmptyState } from "@/components/achordion/empty-state";
import {
  WeeklyStatsSidebar,
  WeeklyStatsSidebarSkeleton,
} from "@/components/achordion/weekly-stats-sidebar";
import { listenBrainzErrorKey } from "@/lib/upstream-error";
import { ownerUsername } from "@/lib/owner-name";
import { Skeleton } from "@/components/ui/skeleton";
import { getTranslations } from "next-intl/server";

async function RecentListensSection({ name }: { name: string }) {
  const t = await getTranslations();
  let listens: Awaited<ReturnType<typeof getRecentListens>> | null = null;
  let errorMessage = t("Listens.retry");
  try {
    // Ask for more than shown: duplicate submissions are filtered out.
    listens = (await getRecentListens(name, { count: 20 })).slice(0, 10);
  } catch (err) {
    errorMessage = (await getTranslations("Errors"))(listenBrainzErrorKey(err));
  }
  if (!listens) {
    return (
      <EmptyState
        title={t("Profile.listenBrainzDown")}
        description={errorMessage}
      />
    );
  }
  return (
    <>
      <LiveScrobbleList username={name} initialListens={listens} />
      {listens.length > 0 && (
        <div className="mt-6 text-center">
          <Link
            href="/listens"
            className="text-muted-foreground hover:text-foreground text-sm underline-offset-4 hover:underline"
          >
            {t("Profile.seeAllHistory")}
          </Link>
        </div>
      )}
    </>
  );
}

function ScrobbleListSkeleton() {
  return (
    <ul className="border-border/60 divide-border/60 divide-y rounded-xl border px-4">
      {Array.from({ length: 10 }).map((_, i) => (
        <li key={i} className="flex items-center gap-3 py-3">
          <Skeleton className="size-12 rounded-md" />
          <div className="flex-1 space-y-2">
            <Skeleton className="h-3.5 w-2/3" />
            <Skeleton className="h-3 w-1/2" />
          </div>
          <Skeleton className="h-3 w-12" />
        </li>
      ))}
    </ul>
  );
}

export default async function OverviewPage() {
  const name = ownerUsername();
  const t = await getTranslations("Profile");
  return (
    <PageShell className="pt-8">
      <div className="grid grid-cols-1 gap-8 lg:grid-cols-[minmax(0,1fr)_280px]">
        <div className="min-w-0">
          <h2 className="mb-4 text-sm font-semibold tracking-wide uppercase">
            {t("recentListens")}
          </h2>
          <Suspense fallback={<ScrobbleListSkeleton />}>
            <RecentListensSection name={name} />
          </Suspense>
        </div>
        <aside className="space-y-4">
          <h2 className="text-sm font-semibold tracking-wide uppercase">
            {t("onRepeat")}
          </h2>
          <Suspense fallback={<WeeklyStatsSidebarSkeleton />}>
            <WeeklyStatsSidebar />
          </Suspense>
        </aside>
      </div>
    </PageShell>
  );
}
