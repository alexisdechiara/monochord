import { Download } from "lucide-react";
import { getFormatter, getTranslations } from "next-intl/server";

import { DataActions } from "@/components/admin/data-actions";
import { ReleasesFollowForm } from "@/components/admin/releases-follow-form";
import { getListenHistory } from "@/lib/listen-history";
import { followedArtists, getFollowRule } from "@/lib/recent-releases";
import { buttonVariants } from "@/components/ui/button";
import { RelativeTime } from "@/components/achordion/relative-time";
import { adminData } from "@/lib/admin-data";
import { displayTimeZone } from "@/lib/display-timezone";
import { bytesUnit } from "@/lib/format-bytes";
import { imageCacheStats } from "@/lib/image-cache";

function Stat({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="bg-card min-w-0 rounded-xl border p-4">
      <dt className="text-muted-foreground text-xs font-medium tracking-wide uppercase">{label}</dt>
      <dd className="mt-1 truncate text-lg font-semibold tabular-nums">{children}</dd>
    </div>
  );
}

export default async function AdminDataPage() {
  const t = await getTranslations("Admin.data");
  const format = await getFormatter();
  const data = await adminData();
  const images = imageCacheStats();
  const bytes = (n: number) => {
    const { value, unit } = bytesUnit(n);
    return format.number(value, { style: "unit", unit, maximumFractionDigits: 1 });
  };
  const day = (ts: number) =>
    format.dateTime(new Date(ts * 1000), { dateStyle: "medium", timeZone: displayTimeZone() });
  const h = data.history;
  const followRule = getFollowRule();
  const { listens } = await getListenHistory();
  const matched = followedArtists(listens, followRule).length;

  return (
    <div className="flex flex-col gap-8">
      <section aria-labelledby="admin-history" className="flex flex-col gap-4">
        <div>
          <h2 id="admin-history" className="text-lg font-semibold">
            {t("history.title")}
          </h2>
          <p className="text-muted-foreground mt-1 text-sm leading-6">{t("history.intro")}</p>
        </div>
        <dl className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <Stat label={t("history.listens")}>{format.number(h.count)}</Stat>
          <Stat label={t("history.state")}>
            {h.syncing ? t("history.syncing") : t(`history.states.${h.state}`)}
          </Stat>
          <Stat label={t("history.lastSync")}>
            {h.syncedAt ? <RelativeTime value={Math.floor(h.syncedAt / 1000)} /> : t("history.never")}
          </Stat>
          <Stat label={t("history.range")}>
            {h.oldestTs && h.newestTs ? `${day(h.oldestTs)} – ${day(h.newestTs)}` : "—"}
          </Stat>
        </dl>
      </section>

      <section aria-labelledby="admin-export" className="flex flex-col gap-4">
        <div>
          <h2 id="admin-export" className="text-lg font-semibold">
            {t("export.title")}
          </h2>
          <p className="text-muted-foreground mt-1 text-sm leading-6">
            {h.count > 0 ? t("export.intro", { count: h.count }) : t("export.empty")}
          </p>
        </div>
        {h.count > 0 && (
          <div className="bg-card divide-border divide-y rounded-xl border">
            {(["csv", "json"] as const).map((f) => (
              <div key={f} className="flex flex-col items-start gap-3 px-4 py-4 sm:flex-row sm:items-center sm:gap-6">
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-medium">{t(`export.${f}.title`)}</p>
                  <p className="text-muted-foreground mt-0.5 text-sm leading-6">{t(`export.${f}.body`)}</p>
                </div>
                <a
                  href={`/admin/export/${f}`}
                  download
                  data-testid={`export-${f}`}
                  className={buttonVariants({ variant: "outline", className: "w-full shrink-0 sm:w-auto pointer-coarse:h-11" })}
                >
                  <Download className="size-4" aria-hidden />
                  {t(`export.${f}.button`)}
                </a>
              </div>
            ))}
          </div>
        )}
      </section>

      <section aria-labelledby="admin-releases" className="flex flex-col gap-4">
        <div>
          <h2 id="admin-releases" className="text-lg font-semibold">
            {t("releases.title")}
          </h2>
          <p className="text-muted-foreground mt-1 text-sm leading-6">{t("releases.intro")}</p>
        </div>
        <ReleasesFollowForm initial={followRule} matched={matched} />
      </section>

      <section aria-labelledby="admin-storage" className="flex flex-col gap-4">
        <div>
          <h2 id="admin-storage" className="text-lg font-semibold">
            {t("storage.title")}
          </h2>
          <p className="text-muted-foreground mt-1 text-sm leading-6">
            {data.database.ok ? t("storage.intro") : t("storage.noDatabase")}
          </p>
        </div>
        <dl className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <Stat label={t("storage.database")}>{bytes(data.database.bytes)}</Stat>
          {data.caches.map((c) => (
            <Stat key={c.store} label={t("storage.cache", { name: c.store })}>
              {t("storage.entries", { count: c.count })}
            </Stat>
          ))}
          <Stat label={t("storage.images")}>
            {t("storage.imagesValue", { count: images.count, size: bytes(images.bytes), budget: bytes(images.budget) })}
          </Stat>
        </dl>
      </section>

      <section aria-labelledby="admin-backups" className="flex flex-col gap-4">
        <div>
          <h2 id="admin-backups" className="text-lg font-semibold">
            {t("backups.title")}
          </h2>
          <p className="text-muted-foreground mt-1 text-sm leading-6">{t("backups.intro")}</p>
        </div>
        {data.backups.length === 0 ? (
          <p className="text-muted-foreground text-sm">{t("backups.none")}</p>
        ) : (
          <ul className="bg-card divide-border divide-y rounded-xl border">
            {data.backups.map((b) => (
              <li key={b.name} className="flex min-w-0 items-center gap-3 px-4 py-2.5 pointer-coarse:py-3">
                <span className="min-w-0 flex-1 truncate font-mono text-sm">{b.name}</span>
                <span className="text-muted-foreground shrink-0 text-xs tabular-nums">{bytes(b.bytes)}</span>
                <a
                  href={`/admin/backups/${b.name}`}
                  download
                  className="text-foreground shrink-0 text-sm font-medium underline-offset-4 hover:underline pointer-coarse:px-2 pointer-coarse:py-2"
                >
                  {t("backups.download")}
                </a>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section aria-labelledby="admin-actions" className="flex flex-col gap-4">
        <h2 id="admin-actions" className="text-lg font-semibold">
          {t("actions.title")}
        </h2>
        <DataActions hasDatabase={data.database.ok} />
      </section>
    </div>
  );
}
