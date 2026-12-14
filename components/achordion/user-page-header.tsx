import { Suspense } from "react";
import { UserAvatar } from "./user-avatar";
import { getPlayingNow } from "@/lib/clients/listenbrainz";
import { withLookupDeadline } from "@/lib/clients/musicbrainz";
import { Skeleton } from "@/components/ui/skeleton";
import { ListenerBioRow } from "./listener-bio-row";
import { ListenerArchetypeChips } from "./listener-archetype-chips";
import { ListenerMilestones } from "./listener-milestones";
import { ListenerFingerprint } from "./listener-fingerprint";
import { LiveOnAirIndicator } from "./live-on-air-indicator";
import { getTranslations } from "next-intl/server";
import { SectionTabs, type SectionTab } from "./section-tabs";

// The header blocks on one upstream call (playing-now). Bound it well
// under the entity-page deadline so a slow ListenBrainz moment
// degrades to the client-polled indicator instead of stalling.
const HEADER_LOOKUP_DEADLINE_MS = 4000;

/** Profile tabs: route + message key in the `Tabs` namespace. */
export const PROFILE_TABS = [
  { href: "/", key: "overview" },
  { href: "/listens", key: "listens" },
  { href: "/stats", key: "stats" },
  { href: "/loves", key: "loves" },
] as const;

/**
 * Profile header shared by every page: avatar, name, template-written
 * listener portrait, chips, live "now playing" line and the tabs.
 */
export async function UserPageHeader({ name }: { name: string }) {
  const t = await getTranslations();
  const tabs: SectionTab[] = PROFILE_TABS.map((tab) => ({
    href: tab.href,
    label: t(`Tabs.${tab.key}`),
  }));
  const initialPlaying = await withLookupDeadline(
    getPlayingNow(name),
    HEADER_LOOKUP_DEADLINE_MS,
  ).catch(() => null);

  return (
    <header className="border-border/60 border-b">
      <div className="mx-auto max-w-7xl px-4 pt-10 pb-0 sm:px-6">
        <div className="relative flex flex-col items-start gap-4 pb-6 sm:flex-row sm:items-start sm:gap-6">
          <UserAvatar
            username={name}
            className="size-16 sm:mt-5 sm:size-20"
            fallbackClassName="text-xl"
          />
          <div className="min-w-0 flex-1">
            <p className="text-muted-foreground text-xs tracking-wide uppercase">
              {t("Profile.eyebrow")}
            </p>
            <h1 className="truncate text-3xl font-semibold tracking-tight sm:text-4xl">
              {name}
            </h1>
            <LiveOnAirIndicator
              username={name}
              initialListen={initialPlaying}
              size="default"
              className="mt-2"
            />
            <Suspense fallback={null}>
              <ListenerBioRow name={name} />
            </Suspense>
            {/* Archetype + milestone chips wrap together as one strip.
                Each child renders bare `<li>` elements. */}
            <ul className="mt-2 flex flex-wrap gap-1.5">
              <Suspense fallback={null}>
                <ListenerArchetypeChips name={name} />
              </Suspense>
              <Suspense fallback={null}>
                <ListenerMilestones name={name} />
              </Suspense>
            </ul>
          </div>
          {/* Fingerprint glyph: hidden on mobile, where its footprint
              crowds the name + chips stack. */}
          <div className="ml-auto hidden shrink-0 self-center sm:flex">
            <Suspense fallback={null}>
              <ListenerFingerprint name={name} size="lg" />
            </Suspense>
          </div>
        </div>
        <SectionTabs tabs={tabs} ariaLabel={t("Tabs.label")} />
      </div>
    </header>
  );
}

/**
 * Header placeholder shown by the layout's <Suspense> while
 * UserPageHeader resolves. Mirrors the real header's shape (avatar +
 * name block + chip row + fingerprint slot + tabs) so the page doesn't
 * shift when the real header streams in, and — crucially — so the tab
 * content below can render immediately instead of waiting on the
 * header's upstream calls.
 */
export function UserPageHeaderSkeleton() {
  return (
    <header className="border-border/60 border-b" aria-hidden>
      <div className="mx-auto max-w-7xl px-4 pt-10 pb-0 sm:px-6">
        <div className="flex flex-col items-start gap-4 pb-6 sm:flex-row sm:items-start sm:gap-6">
          <Skeleton className="size-16 shrink-0 rounded-full sm:mt-5 sm:size-20" />
          <div className="min-w-0 flex-1 space-y-2">
            <Skeleton className="h-3 w-28" />
            <Skeleton className="h-9 w-64 max-w-full" />
            <Skeleton className="h-4 w-44" />
            <div className="flex flex-wrap gap-1.5 pt-1">
              {Array.from({ length: 4 }).map((_, i) => (
                <Skeleton key={i} className="h-6 w-16 rounded-full" />
              ))}
            </div>
          </div>
          <div className="ml-auto hidden shrink-0 self-center sm:block">
            <Skeleton className="size-32 rounded-full" />
          </div>
        </div>
        <div className="flex gap-4 pb-3">
          {Array.from({ length: 4 }).map((_, i) => (
            <Skeleton key={i} className="h-4 w-16" />
          ))}
        </div>
      </div>
    </header>
  );
}
