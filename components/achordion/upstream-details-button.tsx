"use client";

import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { openUpstreamDetails } from "./upstream-details";

/** "See more": opens the ListenBrainz status dialog (`<UpstreamStatusDialog>`). */
export function UpstreamDetailsButton({
  className,
  size = "sm",
}: {
  className?: string;
  size?: "sm" | "default";
}) {
  const t = useTranslations("Upstream");
  return (
    <Button
      variant="outline"
      size={size}
      className={cn("pointer-coarse:h-11 pointer-coarse:px-4", className)}
      onClick={openUpstreamDetails}
    >
      {t("seeMore")}
    </Button>
  );
}
