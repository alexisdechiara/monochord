"use client";

import Link from "next/link";
import { Search } from "lucide-react";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { openSearch } from "@/components/layout/open-search";
import { PageShell } from "./page-shell";

/** The 404 page: a monochord whose string has snapped. */
export function NotFoundView() {
  const t = useTranslations("Errors");
  return (
    <PageShell className="flex flex-col gap-8 pt-14 sm:gap-10 sm:pt-18">
      <svg viewBox="0 0 1200 130" fill="none" aria-hidden className="block w-full">
        <path d="M10 100h1180" className="stroke-border" strokeWidth="2" />
        <path d="M60 100 78 62h12l18 38zM1092 100l18-38h12l18 38z" className="fill-foreground" />
        <g className="stroke-primary" strokeWidth="3" strokeLinecap="round">
          <path vectorEffect="non-scaling-stroke" d="M84 62H560C590 62 596 40 588 26s-28-8-22 8" />
          <path vectorEffect="non-scaling-stroke" d="M1116 62H690c-34 0-52 14-44 30s34 8 26-8" />
        </g>
      </svg>
      <div className="flex flex-col items-start gap-4">
        <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">{t("notFoundTitle")}</h1>
        <p className="text-muted-foreground max-w-prose">{t("notFoundBody")}</p>
        <div className="flex flex-wrap gap-2">
          <Button size="lg" className="pointer-coarse:h-11" nativeButton={false} render={<Link href="/" />}>
            {t("notFoundOverview")}
          </Button>
          <Button size="lg" variant="outline" className="pointer-coarse:h-11" onClick={openSearch}>
            <Search className="size-4" aria-hidden />
            {t("notFoundSearch")}
          </Button>
        </div>
      </div>
    </PageShell>
  );
}
