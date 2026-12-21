"use client";

import Link from "next/link";
import { useTranslations } from "next-intl";
import { cn } from "@/lib/utils";
import { MonochordMark } from "./wordmark-mark";

/**
 * Wordmark linking home: "monochord" in Achordion's letterforms, with
 * the owner's ListenBrainz name where Achordion shows "beta".
 */
export function Wordmark({ owner, className }: { owner: string; className?: string }) {
  const t = useTranslations("Header");
  return (
    <Link
      href="/"
      // Browser extensions sometimes mutate anchors before hydration;
      // suppress the attribute-mismatch warning on layout chrome.
      suppressHydrationWarning
      aria-label={t("home")}
      className={cn("text-foreground inline-flex min-w-0 items-center gap-1.5", className)}
    >
      <MonochordMark className="h-5 w-auto min-w-0 sm:shrink-0" />
      {/* The mark is an aria-hidden SVG; keep the name in the page text. */}
      <span className="sr-only">Monochord</span>
      <span className="text-muted-foreground hidden max-w-[12rem] truncate text-xs font-normal sm:inline">
        {owner}
      </span>
    </Link>
  );
}
