import { getTranslations } from "next-intl/server";
import { Skeleton } from "@/components/ui/skeleton";
import { getGlobalLayout } from "@/lib/page-layout-server";
import { PROFILE_TABS } from "@/lib/profile-tabs";
import { SectionTabs, type SectionTab } from "./section-tabs";
import { PageShareButton } from "./share-button";
import { UserAvatar } from "./user-avatar";

const BAR = "border-border/60 md:border-b";
const ROW = "mx-auto flex max-w-(--page-max) items-center gap-6 px-4 pt-3 sm:px-6 md:h-12 md:items-end md:pt-0";
const NAME = "flex h-10 min-w-0 items-center gap-2.5 md:max-w-[30%] md:shrink-0";

/**
 * Profile header shared by every page: whose profile it is, and the tabs.
 * Below `md` the tabs are in `<BottomNav>`, and the share button takes their
 * place. The rest (what is playing, the portrait) belongs to the overview.
 */
export async function UserPageHeader({ name }: { name: string }) {
  const t = await getTranslations();
  const hiddenTabs = new Set<string>(getGlobalLayout().hiddenTabs);
  const tabs: SectionTab[] = PROFILE_TABS.filter((tab) => !hiddenTabs.has(tab.key)).map((tab) => ({
    href: tab.href,
    label: t(`Tabs.${tab.key}`),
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
          className="min-w-0 flex-1 border-b-0 max-md:hidden sm:mx-0 [&>ul]:px-0"
        />
        <PageShareButton className="ml-auto md:hidden" />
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
        <div className="flex h-10 items-center gap-6 max-md:hidden">
          {PROFILE_TABS.map((tab) => (
            <Skeleton key={tab.key} className="h-4 w-14" />
          ))}
        </div>
      </div>
    </div>
  );
}
