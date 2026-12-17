"use client";

import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";
import { CalendarRange, ChevronDown } from "lucide-react";
import {
  MAIN_PERIODS,
  OTHER_PERIODS,
  PERIOD_COOKIE,
  STATS_PERIODS,
  type StatsPeriod,
} from "@/lib/stats-period";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";

/**
 * Period of the /stats page: the four everyday periods as tabs and the
 * rest behind "Other period" from 640 px up; one menu button below.
 */
export function PeriodPicker({ active }: { active: StatsPeriod }) {
  const t = useTranslations("Stats.range");
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const router = useRouter();

  function href(period: StatsPeriod) {
    const params = new URLSearchParams(searchParams.toString());
    params.delete("range");
    params.set("period", period);
    return `${pathname}?${params.toString()}`;
  }
  // Remember the choice so the next visit to /stats opens on it.
  const remember = (period: StatsPeriod) => {
    document.cookie = `${PERIOD_COOKIE}=${period}; path=/; max-age=31536000; samesite=lax`;
  };
  const go = (value: unknown) => {
    if (!(STATS_PERIODS as readonly unknown[]).includes(value)) return;
    remember(value as StatsPeriod);
    router.push(href(value as StatsPeriod), { scroll: false });
  };
  const otherActive = (OTHER_PERIODS as readonly string[]).includes(active);

  return (
    <>
      {/* Phones: one button, every period in a menu. */}
      <DropdownMenu>
        <DropdownMenuTrigger
          className="border-border/60 bg-muted/40 inline-flex h-11 items-center gap-2 rounded-lg border px-3 text-sm font-medium sm:hidden"
          aria-label={t("pick", { current: t(active) })}
        >
          <CalendarRange className="size-4" aria-hidden />
          {t(active)}
          <ChevronDown className="text-muted-foreground size-4" aria-hidden />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" className="w-56">
          <DropdownMenuRadioGroup value={active} onValueChange={go}>
            {STATS_PERIODS.map((p) => (
              <DropdownMenuRadioItem key={p} value={p} className="min-h-11">
                {t(p)}
              </DropdownMenuRadioItem>
            ))}
          </DropdownMenuRadioGroup>
        </DropdownMenuContent>
      </DropdownMenu>

      <nav
        aria-label={t("label")}
        className="border-border/60 bg-muted/40 hidden items-center gap-1 rounded-lg border p-1 sm:inline-flex"
      >
        {MAIN_PERIODS.map((p) => (
          <Link
            key={p}
            href={href(p)}
            prefetch={false}
            scroll={false}
            onClick={() => remember(p)}
            aria-current={active === p ? "page" : undefined}
            className={cn(
              "flex h-8 items-center rounded-md px-3 text-xs font-medium transition-colors pointer-coarse:h-10",
              active === p ? "bg-background text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground",
            )}
          >
            {t(p)}
          </Link>
        ))}
        <DropdownMenu>
          <DropdownMenuTrigger
            className={cn(
              "flex h-8 items-center gap-1 rounded-md px-3 text-xs font-medium transition-colors pointer-coarse:h-10",
              otherActive ? "bg-background text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground",
            )}
          >
            {otherActive ? t(active) : t("other")}
            <ChevronDown className="size-3.5" aria-hidden />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-48">
            <DropdownMenuRadioGroup value={active} onValueChange={go}>
              {OTHER_PERIODS.map((p) => (
                <DropdownMenuRadioItem key={p} value={p} className="pointer-coarse:min-h-11">
                  {t(p)}
                </DropdownMenuRadioItem>
              ))}
            </DropdownMenuRadioGroup>
          </DropdownMenuContent>
        </DropdownMenu>
      </nav>
    </>
  );
}
