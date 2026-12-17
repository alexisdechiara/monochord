"use client";

import { useEffect, useState, useTransition } from "react";
import { useSession } from "next-auth/react";
import { useRouter } from "next/navigation";
import { Sparkles } from "lucide-react";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { askHistoryAction, historySearchAvailableAction } from "@/app/(app)/(profil)/listens/actions";
import { HISTORY_QUESTION_MAX } from "@/lib/ai/usages-core";

/**
 * Owner-only "ask in plain words" box above the listens filters: the
 * question goes to the AI usage `historySearch`, which answers with the
 * page's own filters. Shown only to the signed-in owner, and only when
 * the usage is on (the server render never contains it).
 */
export function HistoryAsk() {
  const t = useTranslations("Listens.ask");
  const { data: session } = useSession();
  const isOwner = !!session?.user?.isOwner;
  const router = useRouter();
  const [available, setAvailable] = useState(false);
  const [question, setQuestion] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  useEffect(() => {
    if (!isOwner) return;
    let live = true;
    historySearchAvailableAction()
      .then((ok) => live && setAvailable(ok))
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [isOwner]);

  if (!isOwner || !available) return null;

  function submit(e: React.FormEvent) {
    e.preventDefault();
    const q = question.trim();
    if (!q) return;
    setError(null);
    startTransition(async () => {
      const res = await askHistoryAction(q).catch(() => null);
      if (!res) {
        setError(t("errors.upstream"));
        return;
      }
      if (!res.ok) {
        setError(t.has(`errors.${res.error}`) ? t(`errors.${res.error}`) : t("errors.upstream"));
        return;
      }
      const qs = new URLSearchParams(res.params).toString();
      router.push(`/listens${qs ? `?${qs}` : ""}`, { scroll: false });
    });
  }

  return (
    <form onSubmit={submit} className="space-y-1.5" aria-label={t("label")}>
      <div className="flex flex-col gap-2 sm:flex-row">
        <div className="relative min-w-0 flex-1">
          <Sparkles className="text-primary pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2" aria-hidden />
          <Input
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            maxLength={HISTORY_QUESTION_MAX}
            placeholder={t("placeholder")}
            aria-label={t("label")}
            className="pl-9 pointer-coarse:h-11"
          />
        </div>
        <Button type="submit" variant="secondary" disabled={pending || !question.trim()} className="pointer-coarse:h-11">
          {pending ? t("asking") : t("submit")}
        </Button>
      </div>
      <p className="text-muted-foreground text-xs" role={error ? "alert" : undefined}>
        {error ?? t("hint")}
      </p>
    </form>
  );
}
