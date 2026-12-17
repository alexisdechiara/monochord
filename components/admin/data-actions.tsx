"use client";

import { useTransition, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { toast } from "sonner";

import {
  backupNowAction,
  clearCachesAction,
  fullResyncAction,
  syncNowAction,
} from "@/app/(app)/admin/actions";
import { Button } from "@/components/ui/button";

function ActionRow({
  title,
  body,
  children,
}: {
  title: string;
  body: string;
  children: ReactNode;
}) {
  return (
    <div className="flex flex-col items-start gap-3 px-4 py-4 sm:flex-row sm:items-center sm:gap-6">
      <div className="min-w-0 flex-1">
        <p className="text-sm font-medium">{title}</p>
        <p className="text-muted-foreground mt-0.5 text-sm leading-6">{body}</p>
      </div>
      <div className="shrink-0">{children}</div>
    </div>
  );
}

export function DataActions({ hasDatabase }: { hasDatabase: boolean }) {
  const t = useTranslations("Admin.data.actions");
  const tErr = useTranslations("Admin.errors");
  const router = useRouter();
  const [pending, startTransition] = useTransition();

  function run(action: () => Promise<{ ok: boolean; error?: string; value?: unknown }>, done: string) {
    startTransition(async () => {
      const res = await action();
      if (!res.ok) {
        toast.error(tErr((res.error ?? "saveFailed") as "saveFailed"));
        return;
      }
      toast.success(done);
      router.refresh();
    });
  }

  const btn = "pointer-coarse:h-11 w-full sm:w-auto";
  return (
    <div className="bg-card divide-border divide-y rounded-xl border">
      <ActionRow title={t("sync.title")} body={t("sync.body")}>
        <Button variant="outline" className={btn} disabled={pending} onClick={() => run(syncNowAction, t("sync.done"))}>
          {t("sync.button")}
        </Button>
      </ActionRow>
      <ActionRow title={t("resync.title")} body={t("resync.body")}>
        <Button variant="outline" className={btn} disabled={pending} onClick={() => run(fullResyncAction, t("resync.done"))}>
          {t("resync.button")}
        </Button>
      </ActionRow>
      <ActionRow title={t("backup.title")} body={t("backup.body")}>
        <Button
          variant="outline"
          className={btn}
          disabled={pending || !hasDatabase}
          onClick={() => run(backupNowAction, t("backup.done"))}
        >
          {t("backup.button")}
        </Button>
      </ActionRow>
      <ActionRow title={t("clear.title")} body={t("clear.body")}>
        <Button
          variant="outline"
          className={btn}
          disabled={pending || !hasDatabase}
          onClick={() => run(clearCachesAction, t("clear.done"))}
        >
          {t("clear.button")}
        </Button>
      </ActionRow>
    </div>
  );
}
