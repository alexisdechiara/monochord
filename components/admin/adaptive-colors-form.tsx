"use client";

import { useState, useTransition } from "react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";

import { saveAppearanceAction } from "@/app/(app)/admin/actions";

import { AdaptiveSwitch } from "./adaptive-switch";

/** The adaptive switch on /admin/appearance: saves as soon as it is flipped. */
export function AdaptiveColorsForm({ initial }: { initial: boolean }) {
  const t = useTranslations("Admin.adaptive");
  const [adaptive, setAdaptive] = useState(initial);
  const [pending, startTransition] = useTransition();

  function change(next: boolean) {
    setAdaptive(next);
    startTransition(async () => {
      const res = await saveAppearanceAction({ adaptive: next });
      if (res.ok) toast.success(next ? t("savedOn") : t("savedOff"));
      else {
        setAdaptive(!next);
        toast.error(t("error"));
      }
    });
  }

  return (
    <div className="bg-card rounded-xl border p-4 sm:p-6">
      <AdaptiveSwitch checked={adaptive} onChange={change} disabled={pending} />
    </div>
  );
}
