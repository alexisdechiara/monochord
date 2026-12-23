"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { ChartNoAxesColumn, Clock, Heart, House, Waypoints, type LucideIcon } from "lucide-react";
import { useTranslations } from "next-intl";
import { PROFILE_TABS, type ProfileTabKey } from "@/lib/profile-tabs";
import { cn } from "@/lib/utils";

const ICONS: Record<ProfileTabKey, LucideIcon> = {
  overview: House,
  listens: Clock,
  stats: ChartNoAxesColumn,
  loves: Heart,
  relations: Waypoints,
};

/**
 * The profile's pages under the thumb, on every page of the app below `md`,
 * where the profile header has no tabs. `--bottom-nav` (globals.css) is its
 * height: the footer and the notifications leave it free.
 */
export function BottomNav({ hidden }: { hidden: readonly string[] }) {
  const t = useTranslations("Tabs");
  const pathname = usePathname();
  const tabs = PROFILE_TABS.filter((tab) => !hidden.includes(tab.key));
  return (
    <nav
      aria-label={t("label")}
      className="border-border/60 bg-background/95 supports-[backdrop-filter]:bg-background/85 fixed inset-x-0 bottom-0 z-40 border-t pb-[env(safe-area-inset-bottom)] backdrop-blur md:hidden print:hidden"
    >
      <ul className="mx-auto flex h-16 max-w-md px-2">
        {tabs.map((tab) => {
          const Icon = ICONS[tab.key];
          const active = pathname === tab.href;
          return (
            <li key={tab.key} className="min-w-0 flex-1">
              <Link
                href={tab.href}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "focus-visible:ring-ring flex h-full flex-col items-center justify-center gap-1 rounded-md text-xs transition-colors outline-none focus-visible:ring-2 focus-visible:ring-inset",
                  active ? "text-primary font-medium" : "text-muted-foreground hover:text-foreground",
                )}
              >
                <Icon className="size-5" aria-hidden />
                <span className="max-w-full truncate">{t(`short.${tab.key}`)}</span>
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
