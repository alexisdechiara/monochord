"use client";

import { useState, useTransition } from "react";
import { useTranslations } from "next-intl";

import { finishOnboardingAction, saveAppearanceAction, saveThemeAction } from "@/app/(app)/admin/actions";
import { AccentSwatches } from "@/components/admin/accent-swatches";
import { AdaptiveSwitch } from "@/components/admin/adaptive-switch";
import { PresetGrid } from "@/components/admin/theme-editor";
import { ThemePreview } from "@/components/admin/theme-preview";
import { Button } from "@/components/ui/button";
import {
  DEFAULT_THEME,
  MONOCHORD_ACCENT,
  accentOfPrimary,
  deriveTheme,
  exportTheme,
  sameColor,
  type Theme,
} from "@/lib/theme";

const isDefault = (t: Theme) => exportTheme(t) === exportTheme(DEFAULT_THEME);

/** Step 1 of the welcome screen: theme preset, main colour, adaptive colours. */
export function WelcomeThemeStep({ initialTheme, initialAdaptive }: { initialTheme: Theme; initialAdaptive: boolean }) {
  const t = useTranslations("Welcome");
  const tSw = useTranslations("Admin.swatches");
  const [theme, setTheme] = useState(initialTheme);
  const [adaptive, setAdaptive] = useState(initialAdaptive);
  const [failed, setFailed] = useState(false);
  const [pending, startTransition] = useTransition();
  const accent = theme.simple?.accent ?? accentOfPrimary(theme.light.primary);

  function pickAccent(next: string) {
    // The logo violet on Monochord's own look is just Monochord's theme.
    if (sameColor(next, MONOCHORD_ACCENT) && (theme.preset === "monochord" || isDefault(theme) || theme.simple)) {
      setTheme(DEFAULT_THEME);
      return;
    }
    setTheme(deriveTheme({ accent: next, neutral: theme.simple?.neutral ?? "neutral" }, theme));
  }

  function next(save: boolean) {
    setFailed(false);
    startTransition(async () => {
      if (save) {
        const [a, b] = await Promise.all([
          saveThemeAction(isDefault(theme) ? null : theme),
          saveAppearanceAction({ adaptive }),
        ]);
        if (!a.ok || !b.ok) {
          setFailed(true);
          return;
        }
      }
      // Full navigation: the root layout injects the new theme.
      window.location.assign("/welcome?step=layout");
    });
  }

  return (
    <section aria-labelledby="welcome-title" className="bg-card flex flex-col gap-6 rounded-2xl border p-6 shadow-sm sm:p-8">
      <div className="flex flex-col gap-2">
        <p className="text-muted-foreground text-xs">{t("stepOf", { current: 1, total: 2 })}</p>
        <h1 id="welcome-title" className="text-2xl font-semibold tracking-tight">
          {t("title")}
        </h1>
        <p className="text-muted-foreground text-sm leading-6">{t("intro")}</p>
      </div>

      <fieldset className="flex min-w-0 flex-col gap-3">
        <legend className="mb-1 text-sm font-medium">{t("theme")}</legend>
        <PresetGrid current={theme} onPick={setTheme} />
      </fieldset>

      <fieldset className="flex flex-col gap-3">
        <legend className="mb-1 text-sm font-medium">{t("accent")}</legend>
        <AccentSwatches value={accent} onChange={pickAccent} idPrefix="welcome-accent" />
        <p className="text-muted-foreground text-xs leading-5">{tSw("legend")}</p>
      </fieldset>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2" aria-label={t("preview")}>
        <ThemePreview theme={theme} mode="light" />
        <ThemePreview theme={theme} mode="dark" />
      </div>

      <AdaptiveSwitch checked={adaptive} onChange={setAdaptive} id="welcome-adaptive" />

      {failed && (
        <p role="alert" className="text-destructive text-sm">
          {t("error")}
        </p>
      )}

      <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
        <Button type="button" variant="ghost" disabled={pending} onClick={() => next(false)} className="pointer-coarse:h-11">
          {t("skip")}
        </Button>
        <Button type="button" disabled={pending} onClick={() => next(true)} className="pointer-coarse:h-11">
          {t("next")}
        </Button>
      </div>
    </section>
  );
}

/** Step 2 footer: leave the welcome screen for good. */
export function WelcomeFinish() {
  const t = useTranslations("Welcome");
  const [failed, setFailed] = useState(false);
  const [pending, startTransition] = useTransition();
  function finish() {
    setFailed(false);
    startTransition(async () => {
      const res = await finishOnboardingAction();
      if (res.ok) window.location.assign("/");
      else setFailed(true);
    });
  }
  return (
    <div className="flex flex-col gap-3">
      {failed && (
        <p role="alert" className="text-destructive text-sm">
          {t("error")}
        </p>
      )}
      <div className="flex flex-col-reverse gap-2 sm:flex-row sm:items-center sm:justify-between">
        <Button variant="ghost" onClick={() => window.location.assign("/welcome")} className="pointer-coarse:h-11">
          {t("back")}
        </Button>
        <Button disabled={pending} onClick={finish} className="pointer-coarse:h-11">
          {t("finish")}
        </Button>
      </div>
      <p className="text-muted-foreground text-xs leading-5">{t("later")}</p>
    </div>
  );
}
