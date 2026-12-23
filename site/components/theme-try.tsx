"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { cn } from "@/lib/utils";

/** Colours in globals.css (`[data-theme]`), named after the app's presets. */
const THEMES = ["violet", "ocean", "forest", "vinyl", "rose"] as const;

/** Repaints the whole page, as a preset does in the app. Not remembered. */
export function ThemeTry() {
  const t = useTranslations("Try");
  const [theme, setTheme] = useState<(typeof THEMES)[number]>("violet");
  return (
    <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
      <p>{t("label")}</p>
      <div role="group" aria-label={t("group")} className="flex flex-wrap gap-2">
        {THEMES.map((id) => (
          <button
            key={id}
            type="button"
            aria-pressed={theme === id}
            onClick={() => {
              setTheme(id);
              document.documentElement.dataset.theme = id;
            }}
            className={cn(
              "inline-flex h-11 cursor-pointer items-center gap-2 rounded-full border-2 pr-3.5 pl-2.5 text-sm font-medium transition-colors",
              theme === id ? "border-primary" : "border-border hover:bg-muted",
            )}
          >
            <span data-theme={id} className="bg-primary size-5 rounded-full" />
            {t(`themes.${id}`)}
          </button>
        ))}
      </div>
    </div>
  );
}
