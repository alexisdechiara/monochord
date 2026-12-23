import { getTranslations } from "next-intl/server";
import { Skeleton } from "@/components/ui/skeleton";
import { getGlobalLayout } from "@/lib/page-layout-server";
import { SectionTabs, type SectionTab } from "./section-tabs";
import { PageShareButton } from "./share-button";
import { UserAvatar } from "./user-avatar";

/** Profile tabs: route + message key in the `Tabs` namespace. */
export const PROFILE_TABS = [
  { href: "/", key: "overview" },
  { href: "/listens", key: "listens" },
  { href: "/stats", key: "stats" },
  { href: "/loves", key: "loves" },
  { href: "/relations", key: "relations" },
] as const;

/*
 * One bar from `md` up. Below, the name sits on its own 48 px line over the
 * tabs, and the bar sticks 48 px higher than the site header's bottom edge:
 * the name slides under that header and the tabs stay.
 */
const BAR =
  "border-border/60 bg-background/95 supports-[backdrop-filter]:bg-background/80 sticky top-2 z-10 border-b backdrop-blur md:static md:bg-transparent md:backdrop-blur-none";
const ROW = "mx-auto flex max-w-(--page-max) flex-col px-4 sm:px-6 md:h-12 md:flex-row md:items-end md:gap-6";
const NAME = "flex h-12 min-w-0 items-center gap-2.5 md:h-10 md:max-w-[30%] md:shrink-0";

/**
 * Profile header shared by every page: whose profile it is, and the tabs.
 * The rest (what is playing, the portrait) belongs to the overview.
 */
export async function UserPageHeader({ name }: { name: string }) {
  const t = await getTranslations();
  const hiddenTabs = new Set<string>(getGlobalLayout().hiddenTabs);
  const tabs: SectionTab[] = PROFILE_TABS.filter((tab) => !hiddenTabs.has(tab.key)).map((tab) => ({
    href: tab.href,
    label: t(`Tabs.${tab.key}`),
    short: t(`Tabs.short.${tab.key}`),
  }));
  return (
    <div className={BAR}>
      <div className={ROW}>
        <header className={NAME}>
          <UserAvatar username={name} className="size-8 shrink-0" fallbackClassName="text-xs" />
          <h1 className="min-w-0 truncate text-base font-semibold tracking-tight">{name}</h1>
        </header>
        <SectionTabs
          tabs={tabs}
          ariaLabel={t("Tabs.label")}
          trailing={<PageShareButton />}
          className="min-w-0 border-b-0 md:mx-0 md:flex-1 md:[&>ul]:px-0"
        />
      </div>
    </div>
  );
}

/** Same shape as the header, so the page doesn't move when it streams in. */
export function UserPageHeaderSkeleton() {
  return (
    <div className={BAR} aria-hidden>
      <div className={ROW}>
        <div className={NAME}>
          <Skeleton className="size-8 shrink-0 rounded-full" />
          <Skeleton className="h-4 w-28" />
        </div>
        <div className="flex h-10 items-center gap-6 pointer-coarse:h-11">
          {PROFILE_TABS.map((tab) => (
            <Skeleton key={tab.key} className="h-4 w-14" />
          ))}
        </div>
      </div>
    </div>
  );
}
