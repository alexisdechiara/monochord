"use client";

import type { ReactNode } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/utils";

export interface SectionTab {
  href: string;
  label: string;
  /** Shorter label under 640 px, so the four tabs fit a phone. */
  short?: string;
  /** Match this exactly (default true). Set false for parent-prefix matching. */
  exact?: boolean;
}

export function SectionTabs({
  tabs,
  className,
  ariaLabel,
  trailing,
}: {
  tabs: SectionTab[];
  /** Shown after the tabs, pushed to the right (e.g. a share button). */
  trailing?: ReactNode;
  className?: string;
  ariaLabel?: string;
}) {
  const pathname = usePathname();

  return (
    <nav
      aria-label={ariaLabel}
      className={cn(
        // `overflow-y-clip` is critical: the active-tab underline
        // sits at `-bottom-px` on its Link, protruding 1px below the
        // nav's content box. Without an explicit y-axis rule, CSS
        // implicitly upgrades `overflow-y: visible` to `auto` here
        // (because overflow-x is non-visible), which renders a stray
        // vertical scrollbar for that 1px. `clip` doesn't get the
        // upgrade and never shows a scrollbar.
        "border-border/60 -mx-4 overflow-x-auto overflow-y-clip border-b [scrollbar-width:none] sm:-mx-6 [&::-webkit-scrollbar]:hidden",
        className,
      )}
    >
      <ul className="flex min-w-max items-center gap-1 px-4 sm:px-6">
        {tabs.map((tab) => {
          const isActive =
            tab.exact === false
              ? pathname.startsWith(tab.href)
              : pathname === tab.href;
          return (
            <li key={tab.href}>
              <Link
                href={tab.href}
                aria-current={isActive ? "page" : undefined}
                className={cn(
                  "relative inline-flex h-10 items-center px-3 text-sm transition-colors pointer-coarse:h-11",
                  isActive
                    ? "text-foreground"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                {tab.short ? (
                  <>
                    <span className="sm:hidden">{tab.short}</span>
                    <span className="hidden sm:inline">{tab.label}</span>
                  </>
                ) : (
                  tab.label
                )}
                <span
                  aria-hidden
                  className={cn(
                    // Grows in under the new tab, shrinks away under the old one.
                    "bg-foreground absolute inset-x-3 -bottom-px h-0.5 rounded-t-full transition-transform duration-300 ease-(--ease-out-quart)",
                    isActive ? "scale-x-100" : "scale-x-0",
                  )}
                />
              </Link>
            </li>
          );
        })}
        {trailing && <li className="ml-auto flex items-center pl-2">{trailing}</li>}
      </ul>
    </nav>
  );
}
