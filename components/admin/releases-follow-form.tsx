"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { toast } from "sonner";

import { saveReleasesFollowAction, type AdminErrorCode } from "@/app/(app)/admin/actions";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { MAX_FOLLOWED, type FollowRule } from "@/lib/recent-releases-core";

import { INPUT, SELECT } from "./form-classes";

/**
 * Admin › Data: which artists the "New from your artists" card follows,
 * the N most played or every artist past a number of listens.
 */
export function ReleasesFollowForm({ initial, matched }: { initial: FollowRule; matched: number }) {
  const t = useTranslations("Admin.data.releases");
  const tErr = useTranslations("Admin.errors");
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [mode, setMode] = useState<FollowRule["mode"]>(initial.mode);
  const [count, setCount] = useState(initial.mode === "top" ? initial.count : 50);
  const [listens, setListens] = useState(initial.mode === "min" ? initial.listens : 25);

  function save() {
    const rule: FollowRule = mode === "top" ? { mode, count } : { mode, listens };
    startTransition(async () => {
      const res = await saveReleasesFollowAction(rule);
      if (!res.ok) {
        toast.error(tErr(res.error as AdminErrorCode));
        return;
      }
      toast.success(t("saved"));
      router.refresh();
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
        <Label htmlFor="releases-mode">{t("modeLabel")}</Label>
        <select
          id="releases-mode"
          className={SELECT}
          value={mode}
          onChange={(e) => setMode(e.target.value as FollowRule["mode"])}
        >
          <option value="top">{t("modes.top")}</option>
          <option value="min">{t("modes.min")}</option>
        </select>
      </div>
      {mode === "top" ? (
        <div className="flex flex-col gap-2">
          <Label htmlFor="releases-count">{t("countLabel")}</Label>
          <input
            id="releases-count"
            type="number"
            inputMode="numeric"
            min={5}
            max={MAX_FOLLOWED}
            required
            className={`${INPUT} max-w-32`}
            value={count}
            onChange={(e) => setCount(Number(e.target.value))}
          />
        </div>
      ) : (
        <div className="flex flex-col gap-2">
          <Label htmlFor="releases-listens">{t("listensLabel")}</Label>
          <input
            id="releases-listens"
            type="number"
            inputMode="numeric"
            min={1}
            max={100000}
            required
            className={`${INPUT} max-w-32`}
            value={listens}
            onChange={(e) => setListens(Number(e.target.value))}
          />
        </div>
      )}
      <p className="text-muted-foreground text-xs leading-5">
        {t("help", { max: MAX_FOLLOWED })} {t("matched", { count: matched })}
      </p>
      <Button type="submit" className="self-start pointer-coarse:h-11" disabled={pending}>
        {pending ? t("saving") : t("save")}
      </Button>
    </form>
  );
}
