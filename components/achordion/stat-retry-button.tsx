"use client";

import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { RotateCw } from "lucide-react";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";

/** Re-renders the page so a failed stats card fetches again. */
export function StatRetryButton() {
  const t = useTranslations("StatState");
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  return (
    <Button
      variant="outline"
      size="sm"
      className="pointer-coarse:h-11 pointer-coarse:px-4"
      disabled={pending}
      onClick={() => startTransition(() => router.refresh())}
    >
      <RotateCw className={pending ? "animate-spin" : undefined} aria-hidden />
      {t("retry")}
    </Button>
  );
}
