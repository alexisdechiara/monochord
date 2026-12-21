"use client";

import { useEffect, useState } from "react";
import { useSession } from "next-auth/react";
import { useTranslations } from "next-intl";
import { TriangleAlert } from "lucide-react";

/**
 * Owner-only warning when DATA_DIR can't be written: the history cache
 * and the sign-in secret are then lost at every restart, and the
 * "history is building" note would otherwise stay up for days with no
 * explanation. Visitors never see it (and never trigger the check).
 */
export function OwnerDataWarning() {
  const { data: session } = useSession();
  const isOwner = !!session?.user?.isOwner;
  const [writable, setWritable] = useState(true);
  const t = useTranslations("DataWarning");

  useEffect(() => {
    if (!isOwner) return;
    const ctrl = new AbortController();
    fetch("/api/health", { signal: ctrl.signal, cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((d: { dataWritable?: boolean } | null) => {
        if (d && d.dataWritable === false) setWritable(false);
      })
      .catch(() => {});
    return () => ctrl.abort();
  }, [isOwner]);

  if (!isOwner || writable) return null;
  return (
    <div className="mx-auto w-full max-w-(--page-max) px-4 pt-4 sm:px-6">
      <div
        role="alert"
        className="flex items-start gap-3 rounded-lg border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-950 dark:border-amber-700/60 dark:bg-amber-950/40 dark:text-amber-100"
      >
        <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
        <p className="min-w-0">
          <span className="font-semibold">{t("title")}</span> {t("body")}
        </p>
      </div>
    </div>
  );
}
