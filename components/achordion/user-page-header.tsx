import { Suspense } from "react";
import { UserAvatar } from "./user-avatar";
import { getPlayingNow } from "@/lib/clients/listenbrainz";
import { withLookupDeadline } from "@/lib/clients/musicbrainz";
import { Skeleton } from "@/components/ui/skeleton";
import { ListenerBioRow } from "./listener-bio-row";
import { ListenerArchetypeChips } from "./listener-archetype-chips";
import { ListenerMilestones } from "./listener-milestones";
import { NowPlayingDisc, type LastListen } from "./now-playing-disc";
import { getFormatter, getLocale, getTranslations } from "next-intl/server";
import { aiPortrait } from "@/lib/ai/usages/listener-portrait";
import { inLanguage } from "@/lib/ai/usages-core";
import Link from "next/link";
import { getListenHistory } from "@/lib/listen-history";
import { profileFacts } from "@/lib/profile-facts";
import { listenerPortrait } from "@/lib/listener-portrait";
import { nowSeconds } from "@/lib/listen-aggregate";
import { displayTimeZone } from "@/lib/display-timezone";
import { artistHref } from "@/lib/entity-links";
import { IconTooltip } from "@/components/ui/icon-tooltip";
import { SectionTabs, type SectionTab } from "./section-tabs";
import { getGlobalLayout } from "@/lib/page-layout-server";
import { PageShareButton } from "./share-button";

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
 * Profile header shared by every page: avatar, "listening since"
 * eyebrow, name, template-written listener portrait, chips (archetypes,
 * discovery of the month, milestones), the now-playing record and the
 * tabs. The since month, the discovery and the last listen come from
 * the cached history on disk (no upstream call).
 */
export async function UserPageHeader({ name }: { name: string }) {
  const [t, format, history, written, locale] = await Promise.all([
    getTranslations(),
    getFormatter(),
    getListenHistory().catch(() => null),
    aiPortrait().catch(() => null),
    getLocale(),
  ]);
  // Portrait written by the AI usage `listenerPortrait` (monthly job), when on.
  const writtenText = written ? inLanguage(written, locale.slice(0, 2)) : null;
  const listens = history?.listens ?? [];
  const facts = profileFacts(
    listens,
    nowSeconds(),
    displayTimeZone(),
    history?.status.complete ?? false,
  );
  // Portrait from the history when there is one (artists keyed by name,
  // so one artist never shows twice); ListenBrainz statistics before
  // the first sync.
  const portrait = listens.length
    ? listenerPortrait(
        listens,
        nowSeconds(),
        displayTimeZone(),
        history?.status.complete ?? false,
      )
    : null;
  const newest = listens[0];
  const lastListen: LastListen | null = newest
    ? {
        ts: newest.ts,
        track: newest.track,
        artist: newest.artist,
        recordingMbid: newest.recordingMbid,
        artistMbid: newest.artistMbids[0] ?? null,
      }
    : null;
  const eyebrow = facts.since
    ? t("Profile.eyebrowSince", {
        date: format.dateTime(
          new Date(Date.UTC(facts.since.year, facts.since.month - 1, 15)),
          {
            month: "long",
            year: "numeric",
            timeZone: "UTC",
          },
        ),
      })
    : t("Profile.eyebrow");
  const discovery = facts.discovery;
  const hiddenTabs = new Set<string>(getGlobalLayout().hiddenTabs);
  const tabs: SectionTab[] = PROFILE_TABS.filter(
    (tab) => !hiddenTabs.has(tab.key),
  ).map((tab) => ({
    href: tab.href,
    label: t(`Tabs.${tab.key}`),
    short: t(`Tabs.short.${tab.key}`),
  }));
  const initialPlaying = await withLookupDeadline(
    getPlayingNow(name),
    HEADER_LOOKUP_DEADLINE_MS,
  ).catch(() => null);

  return (
    <>
      <header>
        <div className="mx-auto max-w-(--page-max) px-4 pt-6 pb-0 sm:px-6 sm:pt-10">
          <div className="relative flex flex-col items-start gap-4 pb-6 sm:flex-row sm:flex-wrap sm:items-start sm:gap-6">
            <UserAvatar
              username={name}
              className="hidden size-20 sm:mt-5 sm:block"
              fallbackClassName="text-xl"
            />
            <div className="w-full min-w-0 sm:w-auto sm:flex-[1_1_420px]">
              <p className="text-muted-foreground text-xs tracking-wide uppercase">
                {eyebrow}
              </p>
              {/* Below 640 px the avatar shrinks onto the name line. */}
              <div className="flex min-w-0 items-center gap-3">
                <UserAvatar
                  username={name}
                  className="size-12 shrink-0 sm:hidden"
                  fallbackClassName="text-base"
                />
                <h1 className="min-w-0 truncate text-3xl font-semibold tracking-tight sm:text-4xl">
                  {name}
                </h1>
              </div>
              <Suspense fallback={null}>
                <ListenerBioRow name={name} artists={portrait?.spinning} />
              </Suspense>
              {writtenText && (
                <p lang={writtenText.lang} className="text-muted-foreground mt-1.5 max-w-2xl text-sm leading-6">
                  {writtenText.text}{" "}
                  <span className="text-muted-foreground/80 text-xs">{t("Profile.aiPortraitNote")}</span>
                </p>
              )}
              {/* Archetype, discovery and milestone chips wrap together as
                one strip. Each child renders bare `<li>` elements. */}
              <ul className="mt-2 flex flex-wrap gap-1.5">
                <Suspense fallback={null}>
                  <ListenerArchetypeChips
                    name={name}
                    archetypes={portrait?.archetypes}
                  />
                </Suspense>
                {discovery && (
                  <li className="inline-flex">
                    <IconTooltip
                      side="top"
                      align="center"
                      label={
                        <span className="block max-w-[260px] text-left text-xs leading-4 whitespace-normal normal-case tracking-normal">
                          {t("Profile.discoveryWhy", {
                            count: discovery.count,
                          })}
                        </span>
                      }
                      className="bg-primary/15 text-primary h-6 max-w-[260px] items-center rounded-full px-2.5 text-xs font-medium"
                    >
                      <span className="truncate">
                        {t.rich("Profile.discovery", {
                          artist: () => (
                            <Link
                              href={artistHref({
                                mbid: discovery.mbid,
                                name: discovery.name,
                              })}
                              prefetch={false}
                              className="underline-offset-2 hover:underline"
                            >
                              {discovery.name}
                            </Link>
                          ),
                        })}
                      </span>
                    </IconTooltip>
                  </li>
                )}
                <Suspense fallback={null}>
                  {/* "Listening since" is already in the eyebrow when the
                    history knows the first month. */}
                  <ListenerMilestones
                    name={name}
                    omit={facts.since ? ["listeningSince"] : []}
                  />
                </Suspense>
              </ul>
            </div>
            <NowPlayingDisc
              username={name}
              initialListen={initialPlaying}
              lastListen={lastListen}
              className="sm:ml-auto sm:self-center"
            />
          </div>
        </div>
      </header>
      {/* Outside <header> so it can stay under the site header while the
        page scrolls on phones (a sticky element only sticks inside its
        parent). */}
      <div className="border-border/60 bg-background/95 supports-[backdrop-filter]:bg-background/80 sticky top-14 z-10 border-b backdrop-blur sm:static sm:bg-transparent sm:backdrop-blur-none">
        <div className="mx-auto max-w-(--page-max) px-4 sm:px-6">
          <SectionTabs
            tabs={tabs}
            ariaLabel={t("Tabs.label")}
            trailing={<PageShareButton />}
            className="border-b-0"
          />
        </div>
      </div>
    </>
  );
}

/**
 * Header placeholder shown by the layout's <Suspense> while
 * UserPageHeader resolves. Mirrors the real header's shape (avatar +
 * name block + chip row + now-playing card + tabs) so the page doesn't
 * shift when the real header streams in, and — crucially — so the tab
 * content below can render immediately instead of waiting on the
 * header's upstream calls.
 */
export function UserPageHeaderSkeleton() {
  return (
    <header className="border-border/60 border-b" aria-hidden>
      <div className="mx-auto max-w-(--page-max) px-4 pt-10 pb-0 sm:px-6">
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
          <Skeleton className="h-20 w-full rounded-xl sm:ml-auto sm:w-80 sm:self-center" />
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
