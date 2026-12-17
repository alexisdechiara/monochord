"use client";

import { useTranslations } from "next-intl";

import { themeStyle, type Theme } from "@/lib/theme";

/**
 * A miniature profile page painted with the theme being edited: the
 * theme's tokens are set as CSS variables on this box only, so the rest
 * of the admin keeps the current look until the owner applies it.
 */
export function ThemePreview({ theme, mode }: { theme: Theme; mode: "light" | "dark" }) {
  const t = useTranslations("Admin.appearance.preview");
  const bars = [92, 74, 61, 48, 33];
  return (
    <div
      style={themeStyle(theme, mode)}
      className="bg-background text-foreground overflow-hidden rounded-xl border font-sans"
      aria-label={t("label")}
      role="img"
    >
      <div className="border-border flex items-center justify-between gap-2 border-b px-4 py-3">
        <span className="truncate text-base font-semibold tracking-tight">monochord</span>
        <span className="bg-primary text-primary-foreground rounded-md px-2.5 py-1 text-xs font-medium">
          {t("button")}
        </span>
      </div>
      <div className="flex flex-col gap-4 p-4">
        <div className="flex gap-4 text-sm">
          <span className="border-foreground border-b-2 pb-1 font-medium">{t("tabOverview")}</span>
          <span className="text-muted-foreground pb-1">{t("tabListens")}</span>
          <span className="text-muted-foreground pb-1">{t("tabStats")}</span>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div className="bg-card text-card-foreground rounded-lg border p-3">
            <p className="text-muted-foreground text-[11px] font-medium tracking-wide uppercase">
              {t("kpiLabel")}
            </p>
            <p className="mt-1 text-xl font-semibold tabular-nums">12 480</p>
          </div>
          <div className="bg-muted rounded-lg p-3">
            <p className="text-muted-foreground text-[11px] font-medium tracking-wide uppercase">
              {t("mutedLabel")}
            </p>
            <p className="mt-1 text-xl font-semibold tabular-nums">342</p>
          </div>
        </div>
        <div className="bg-card text-card-foreground flex flex-col gap-2 rounded-lg border p-3">
          {bars.map((w, i) => (
            <div key={i} className="flex items-center gap-2">
              <span className="text-muted-foreground w-4 text-right text-xs tabular-nums">{i + 1}</span>
              <div className="bg-muted h-2 min-w-0 flex-1 overflow-hidden rounded-full">
                <div
                  className="h-full rounded-full"
                  style={{ width: `${w}%`, background: `var(--chart-${i + 1})` }}
                />
              </div>
            </div>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <span className="bg-secondary text-secondary-foreground rounded-md px-2.5 py-1 text-xs font-medium">
            {t("secondary")}
          </span>
          <span className="bg-accent text-accent-foreground rounded-md px-2.5 py-1 text-xs font-medium">
            {t("accent")}
          </span>
          <span className="border-input rounded-md border px-2.5 py-1 text-xs">{t("input")}</span>
          <span className="text-destructive text-xs font-medium">{t("destructive")}</span>
        </div>
        <p className="text-muted-foreground text-xs leading-5">{t("body")}</p>
      </div>
    </div>
  );
}
