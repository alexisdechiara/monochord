"use client";

import { useState, useTransition } from "react";
import { useTranslations } from "next-intl";
import { Sparkles, Wand2 } from "lucide-react";
import { toast } from "sonner";

import {
  draftProfileDescriptionAction,
  saveProfileDescriptionAction,
  type AdminErrorCode,
  type DescriptionDraftError,
} from "@/app/(app)/admin/actions";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { PROFILE_DESCRIPTION_MAX } from "@/lib/ai/usages-core";

/**
 * The owner's profile description (shown under their name). Two draft
 * buttons fill the box without saving: one written from the history by
 * template (always there), one by the AI (only when the key is set and
 * the "Listener portrait" usage is on). The owner edits, then saves.
 */
export function ProfileDescriptionForm({
  initial,
  aiAvailable,
}: {
  initial: string;
  aiAvailable: boolean;
}) {
  const t = useTranslations("Admin.profile");
  const tErr = useTranslations("Admin.errors");
  const [text, setText] = useState(initial);
  const [error, setError] = useState<{ admin: AdminErrorCode } | { draft: DescriptionDraftError } | null>(null);
  const [pending, startTransition] = useTransition();
  const [drafting, setDrafting] = useState<"template" | "ai" | null>(null);

  function draft(mode: "template" | "ai") {
    if (text.trim() && !window.confirm(t("replaceConfirm"))) return;
    setError(null);
    setDrafting(mode);
    startTransition(async () => {
      const res = await draftProfileDescriptionAction(mode);
      setDrafting(null);
      if (!res.ok) return setError({ draft: res.error });
      setText(res.value);
    });
  }

  function save() {
    setError(null);
    startTransition(async () => {
      const res = await saveProfileDescriptionAction(text);
      if (!res.ok) return setError({ admin: res.error });
      toast.success(t("saved"));
    });
  }

  return (
    <form
      className="bg-card flex max-w-xl flex-col gap-4 rounded-xl border p-4 sm:p-6"
      onSubmit={(e) => {
        e.preventDefault();
        save();
      }}
    >
      <div className="flex flex-col gap-2">
        <Label htmlFor="admin-description">{t("label")}</Label>
        <textarea
          id="admin-description"
          value={text}
          maxLength={PROFILE_DESCRIPTION_MAX}
          rows={4}
          disabled={pending}
          placeholder={t("placeholder")}
          aria-describedby="admin-description-help"
          onChange={(e) => setText(e.target.value)}
          className="border-input focus-visible:border-ring focus-visible:ring-ring/50 dark:bg-input/30 min-h-24 w-full min-w-0 rounded-lg border bg-transparent px-3 py-2 text-base leading-6 outline-none focus-visible:ring-3 disabled:opacity-50 md:text-sm"
        />
        <div className="text-muted-foreground flex flex-wrap justify-between gap-2 text-xs leading-5">
          <p id="admin-description-help">{t("help")}</p>
          <p aria-live="polite">{t("count", { count: text.length, max: PROFILE_DESCRIPTION_MAX })}</p>
        </div>
      </div>
      <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap">
        <Button type="button" variant="outline" disabled={pending} onClick={() => draft("template")} className="pointer-coarse:h-11">
          <Wand2 aria-hidden />
          {drafting === "template" ? t("drafting") : t("draftTemplate")}
        </Button>
        {aiAvailable && (
          <Button type="button" variant="outline" disabled={pending} onClick={() => draft("ai")} className="pointer-coarse:h-11">
            <Sparkles aria-hidden />
            {drafting === "ai" ? t("drafting") : t("draftAi")}
          </Button>
        )}
      </div>
      {!aiAvailable && <p className="text-muted-foreground text-xs leading-5">{t("aiOff")}</p>}
      {error && (
        <p role="alert" className="text-destructive text-sm">
          {"admin" in error ? tErr(error.admin) : t(`errors.${error.draft}`)}
        </p>
      )}
      <div>
        <Button type="submit" disabled={pending} className="pointer-coarse:h-11">
          {t("save")}
        </Button>
      </div>
    </form>
  );
}
