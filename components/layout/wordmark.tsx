"use client";

import Link from "next/link";
import { useTranslations } from "next-intl";
import { cn } from "@/lib/utils";

/** Text wordmark linking home. */
export function Wordmark({ className }: { className?: string }) {
  const t = useTranslations("Header");
  return (
    <Link
      href="/"
      // Browser extensions sometimes mutate anchors before hydration;
      // suppress the attribute-mismatch warning on layout chrome.
      suppressHydrationWarning
      aria-label={t("home")}
      className={cn(
        "text-foreground text-base font-semibold tracking-tight",
        className,
      )}
    >
      Monochord
    </Link>
  );
}
