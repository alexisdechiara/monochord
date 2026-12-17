"use client";

import { useMemo, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { useTheme } from "next-themes";
import { useFormatter, useTranslations } from "next-intl";
import { toast } from "sonner";
import { Check, Download, Upload } from "lucide-react";

import { saveThemeAction, type AdminErrorCode } from "@/app/(app)/admin/actions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { formatOklch, parseColor, rgbToOklch, toHex } from "@/lib/color";
import {
  DEFAULT_THEME,
  NEUTRALS,
  RADIUS_MAX,
  RADIUS_MIN,
  THEME_FONTS,
  THEME_PRESETS,
  contrastIssues,
  deriveTheme,
  exportTheme,
  exportThemeCss,
  importTheme,
  type Neutral,
  type Theme,
  type ThemeFont,
  type ThemeToken,
} from "@/lib/theme";
import { cn } from "@/lib/utils";

import { SELECT } from "./form-classes";
import { ThemePreview } from "./theme-preview";

const TABS = ["presets", "simple", "advanced", "share"] as const;
type Tab = (typeof TABS)[number];
type Mode = "light" | "dark";

const FONT_NAMES: Record<ThemeFont, string> = {
  geist: "Geist",
  inter: "Inter",
  "ibm-plex-sans": "IBM Plex Sans",
  "dm-sans": "DM Sans",
  "space-grotesk": "Space Grotesk",
  "source-serif": "Source Serif",
};

/** Tokens grouped for the advanced editor. */
const GROUPS: { id: string; tokens: ThemeToken[] }[] = [
  { id: "surfaces", tokens: ["background", "foreground", "card", "card-foreground", "popover", "popover-foreground"] },
  { id: "actions", tokens: ["primary", "primary-foreground", "secondary", "secondary-foreground", "accent", "accent-foreground", "destructive"] },
  { id: "quiet", tokens: ["muted", "muted-foreground", "border", "input", "ring"] },
  { id: "charts", tokens: ["chart-1", "chart-2", "chart-3", "chart-4", "chart-5"] },
];

const sameTheme = (a: Theme, b: Theme) => exportTheme(a) === exportTheme(b);

export function ThemeEditor({ initial, isCustom }: { initial: Theme; isCustom: boolean }) {
  const t = useTranslations("Admin.appearance");
  const tErr = useTranslations("Admin.errors");
  const format = useFormatter();
  const router = useRouter();
  const { resolvedTheme } = useTheme();
  const [theme, setTheme] = useState<Theme>(initial);
  const [saved, setSaved] = useState<Theme>(initial);
  const [custom, setCustom] = useState(isCustom);
  const [tab, setTab] = useState<Tab>(initial.simple ? "simple" : initial.preset ? "presets" : "advanced");
  const [modeChoice, setModeChoice] = useState<Mode | null>(null);
  const mode: Mode = modeChoice ?? (resolvedTheme === "dark" ? "dark" : "light");
  const [acceptLowContrast, setAcceptLowContrast] = useState(false);
  const [error, setError] = useState<AdminErrorCode | null>(null);
  const [pending, startTransition] = useTransition();

  const issues = useMemo(() => contrastIssues(theme), [theme]);
  const dirty = !sameTheme(theme, saved);
  const simple = theme.simple ?? {
    accent: toHex(parseColor(theme.light.primary) ?? parseColor("#171717")!),
    neutral: "neutral" as Neutral,
  };

  function update(next: Theme) {
    setTheme(next);
    setAcceptLowContrast(false);
  }

  function updateSimple(patch: Partial<typeof simple>) {
    update(deriveTheme({ ...simple, ...patch }, theme));
  }

  function updateGeneral(patch: Partial<Pick<Theme, "name" | "radius" | "font">>) {
    update({ ...theme, ...patch, preset: undefined });
  }

  function updateToken(token: ThemeToken, value: string) {
    update({ ...theme, [mode]: { ...theme[mode], [token]: value }, simple: undefined, preset: undefined });
  }

  function apply(next: Theme | null) {
    setError(null);
    startTransition(async () => {
      const res = await saveThemeAction(next);
      if (!res.ok) {
        setError(res.error);
        return;
      }
      const now = next ?? DEFAULT_THEME;
      setSaved(now);
      setTheme(now);
      setCustom(next !== null);
      toast.success(next ? t("applied") : t("resetDone"));
      router.refresh();
    });
  }

  const blocked = issues.length > 0 && !acceptLowContrast;

  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,22rem)]">
      <div className="flex min-w-0 flex-col gap-5">
        <div role="tablist" aria-label={t("tabsLabel")} className="bg-muted flex w-full gap-1 overflow-x-auto rounded-lg p-1 sm:w-fit">
          {TABS.map((id) => (
            <button
              key={id}
              type="button"
              role="tab"
              id={`theme-tab-${id}`}
              aria-selected={tab === id}
              aria-controls={`theme-panel-${id}`}
              onClick={() => setTab(id)}
              className={cn(
                "flex-1 shrink-0 rounded-md px-3 py-1.5 text-sm font-medium whitespace-nowrap transition-colors pointer-coarse:py-2.5 sm:flex-none",
                tab === id ? "bg-background text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground",
              )}
            >
              {t(`tabs.${id}`)}
            </button>
          ))}
        </div>

        <div role="tabpanel" id={`theme-panel-${tab}`} aria-labelledby={`theme-tab-${tab}`} className="min-w-0">
          {tab === "presets" && (
            <PresetGrid current={theme} onPick={(p) => update(p)} />
          )}

          {tab === "simple" && (
            <div className="bg-card flex flex-col gap-5 rounded-xl border p-4 sm:p-6">
              <p className="text-muted-foreground text-sm leading-6">{t("simple.intro")}</p>
              <div className="flex flex-col gap-2">
                <Label htmlFor="theme-accent">{t("simple.accent")}</Label>
                <div className="flex items-center gap-2">
                  <input
                    id="theme-accent"
                    type="color"
                    value={simple.accent.startsWith("#") ? simple.accent : toHex(parseColor(simple.accent) ?? parseColor("#171717")!)}
                    onChange={(e) => updateSimple({ accent: e.target.value })}
                    className="border-input h-9 w-12 shrink-0 cursor-pointer rounded-md border bg-transparent p-1 pointer-coarse:h-11 pointer-coarse:w-14"
                  />
                  <Input
                    aria-label={t("simple.accentText")}
                    value={simple.accent}
                    spellCheck={false}
                    onChange={(e) => {
                      if (parseColor(e.target.value)) updateSimple({ accent: e.target.value.trim() });
                    }}
                    className="max-w-40 font-mono pointer-coarse:h-11"
                  />
                </div>
              </div>
              <fieldset className="flex flex-col gap-2">
                <legend className="mb-2 text-sm font-medium">{t("simple.neutral")}</legend>
                <div className="grid grid-cols-3 gap-2">
                  {NEUTRALS.map((n) => (
                    <button
                      key={n}
                      type="button"
                      aria-pressed={simple.neutral === n}
                      onClick={() => updateSimple({ neutral: n })}
                      className={cn(
                        "rounded-lg border px-3 py-2 text-sm transition-colors pointer-coarse:py-3",
                        simple.neutral === n ? "border-foreground font-medium" : "text-muted-foreground hover:text-foreground",
                      )}
                    >
                      {t(`simple.neutrals.${n}`)}
                    </button>
                  ))}
                </div>
              </fieldset>
              <p className="text-muted-foreground text-xs leading-5">{t("simple.note")}</p>
            </div>
          )}

          {tab === "advanced" && (
            <div className="bg-card flex flex-col gap-5 rounded-xl border p-4 sm:p-6">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <p className="text-muted-foreground text-sm leading-6">{t("advanced.intro")}</p>
                <ModeSwitch mode={mode} onChange={setModeChoice} />
              </div>
              {GROUPS.map((g) => (
                <fieldset key={g.id} className="flex flex-col gap-2">
                  <legend className="mb-1 text-sm font-medium">{t(`advanced.groups.${g.id}`)}</legend>
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    {g.tokens.map((token) => (
                      <TokenField
                        key={`${mode}-${token}`}
                        token={token}
                        label={t(`tokens.${token}`)}
                        value={theme[mode][token]}
                        onChange={(v) => updateToken(token, v)}
                      />
                    ))}
                  </div>
                </fieldset>
              ))}
            </div>
          )}

          {tab === "share" && <ShareTab theme={theme} onImport={(next) => { update(next); setTab("advanced"); }} />}
        </div>

        <div className="bg-card flex flex-col gap-5 rounded-xl border p-4 sm:p-6">
          <h3 className="text-sm font-semibold">{t("general.title")}</h3>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="flex flex-col gap-2">
              <Label htmlFor="theme-name">{t("general.name")}</Label>
              <Input
                id="theme-name"
                value={theme.name}
                maxLength={60}
                onChange={(e) => updateGeneral({ name: e.target.value })}
                className="pointer-coarse:h-11"
              />
            </div>
            <div className="flex flex-col gap-2">
              <Label htmlFor="theme-font">{t("general.font")}</Label>
              <select
                id="theme-font"
                className={SELECT}
                value={theme.font}
                onChange={(e) => updateGeneral({ font: e.target.value as ThemeFont })}
              >
                {THEME_FONTS.map((f) => (
                  <option key={f} value={f}>
                    {FONT_NAMES[f]}
                  </option>
                ))}
              </select>
            </div>
            <div className="flex flex-col gap-2 sm:col-span-2">
              <div className="flex items-center justify-between">
                <Label htmlFor="theme-radius">{t("general.radius")}</Label>
                <span className="text-muted-foreground text-xs tabular-nums">
                  {format.number(theme.radius, { maximumFractionDigits: 3 })} rem
                </span>
              </div>
              <input
                id="theme-radius"
                type="range"
                min={RADIUS_MIN}
                max={RADIUS_MAX}
                step={0.125}
                value={theme.radius}
                onChange={(e) => updateGeneral({ radius: Number(e.target.value) })}
                className="accent-primary h-9 w-full pointer-coarse:h-11"
              />
            </div>
          </div>
        </div>
      </div>

      <aside className="flex min-w-0 flex-col gap-4 lg:sticky lg:top-20 lg:self-start" aria-label={t("preview.title")}>
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-sm font-semibold">{t("preview.title")}</h3>
          <ModeSwitch mode={mode} onChange={setModeChoice} />
        </div>
        <ThemePreview theme={theme} mode={mode} />

        <ContrastReport issues={issues} />

        {issues.length > 0 && (
          <label className="flex items-start gap-2 text-sm">
            <input
              type="checkbox"
              checked={acceptLowContrast}
              onChange={(e) => setAcceptLowContrast(e.target.checked)}
              className="accent-primary mt-1 size-4 shrink-0 pointer-coarse:size-5"
            />
            <span>{t("contrast.accept")}</span>
          </label>
        )}

        {error && (
          <p role="alert" className="text-destructive text-sm">
            {tErr(error)}
          </p>
        )}

        <div className="flex flex-col gap-2 sm:flex-row lg:flex-col">
          <Button
            type="button"
            disabled={pending || blocked || (!dirty && custom)}
            onClick={() => apply(theme)}
            className="pointer-coarse:h-11"
          >
            {pending ? t("applying") : t("apply")}
          </Button>
          {dirty && (
            <Button type="button" variant="outline" disabled={pending} onClick={() => update(saved)} className="pointer-coarse:h-11">
              {t("discard")}
            </Button>
          )}
          {custom && (
            <Button type="button" variant="ghost" disabled={pending} onClick={() => apply(null)} className="pointer-coarse:h-11">
              {t("reset")}
            </Button>
          )}
        </div>
        <p className="text-muted-foreground text-xs leading-5">
          {t.rich("safety", { code: (chunks) => <code className="bg-muted rounded px-1 py-0.5 font-mono">{chunks}</code> })}
        </p>
      </aside>
    </div>
  );
}

function ModeSwitch({ mode, onChange }: { mode: Mode; onChange: (m: Mode) => void }) {
  const t = useTranslations("Admin.appearance.modes");
  return (
    <div role="group" aria-label={t("label")} className="bg-muted flex shrink-0 gap-1 rounded-lg p-1">
      {(["light", "dark"] as const).map((m) => (
        <button
          key={m}
          type="button"
          aria-pressed={mode === m}
          onClick={() => onChange(m)}
          className={cn(
            "rounded-md px-2.5 py-1 text-xs font-medium transition-colors pointer-coarse:px-3 pointer-coarse:py-2",
            mode === m ? "bg-background text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground",
          )}
        >
          {t(m)}
        </button>
      ))}
    </div>
  );
}

function PresetGrid({ current, onPick }: { current: Theme; onPick: (t: Theme) => void }) {
  const t = useTranslations("Admin.appearance.presets");
  return (
    <div className="grid grid-cols-2 gap-3 xl:grid-cols-3">
      {THEME_PRESETS.map(({ id, theme }) => {
        const active = current.preset === id;
        return (
          <button
            key={id}
            type="button"
            aria-pressed={active}
            onClick={() => onPick(theme)}
            className={cn(
              "bg-card flex min-w-0 flex-col gap-3 rounded-xl border p-3 text-left transition-colors hover:border-foreground/40",
              active && "border-foreground ring-foreground/10 ring-2",
            )}
          >
            <div className="flex gap-1.5" aria-hidden>
              {(["background", "primary", "chart-1", "muted", "foreground"] as const).map((tk) => (
                <span key={tk} className="size-6 rounded-full border" style={{ background: theme.light[tk] }} />
              ))}
            </div>
            <div className="flex min-w-0 items-center justify-between gap-2">
              <span className="truncate text-sm font-medium">{t.has(id) ? t(id) : theme.name}</span>
              {active && <Check aria-hidden className="size-4 shrink-0" />}
            </div>
            <span className="text-muted-foreground text-xs">{FONT_NAMES[theme.font]}</span>
          </button>
        );
      })}
    </div>
  );
}

function TokenField({
  token,
  label,
  value,
  onChange,
}: {
  token: ThemeToken;
  label: string;
  value: string;
  onChange: (v: string) => void;
}) {
  const [text, setText] = useState(value);
  const parsed = parseColor(text);
  const id = `token-${token}`;
  return (
    <div className="flex min-w-0 items-center gap-2 rounded-lg border p-2">
      <input
        type="color"
        aria-label={label}
        value={toHex(parseColor(value) ?? { r: 0, g: 0, b: 0, a: 1 })}
        onChange={(e) => {
          const picked = parseColor(e.target.value)!;
          const alpha = parseColor(value)?.a ?? 1;
          const next = formatOklch({ ...rgbToOklch(picked), a: alpha });
          setText(next);
          onChange(next);
        }}
        className="h-8 w-9 shrink-0 cursor-pointer rounded-md border bg-transparent p-0.5 pointer-coarse:h-11 pointer-coarse:w-11"
      />
      <div className="flex min-w-0 flex-1 flex-col">
        <label htmlFor={id} className="truncate text-xs font-medium">
          {label}
        </label>
        <input
          id={id}
          value={text}
          spellCheck={false}
          aria-invalid={!parsed || undefined}
          onChange={(e) => {
            setText(e.target.value);
            if (parseColor(e.target.value)) onChange(e.target.value.trim());
          }}
          className="text-muted-foreground aria-invalid:text-destructive w-full min-w-0 truncate bg-transparent font-mono text-xs outline-none pointer-coarse:py-1.5"
        />
      </div>
    </div>
  );
}

function ContrastReport({ issues }: { issues: ReturnType<typeof contrastIssues> }) {
  const t = useTranslations("Admin.appearance");
  const format = useFormatter();
  if (issues.length === 0) {
    return (
      <p className="text-muted-foreground flex items-center gap-2 text-sm">
        <Check aria-hidden className="size-4 shrink-0" />
        {t("contrast.allGood")}
      </p>
    );
  }
  return (
    <div role="status" className="border-destructive/40 flex flex-col gap-2 rounded-lg border p-3">
      <p className="text-sm font-medium">{t("contrast.title", { count: issues.length })}</p>
      <ul className="flex flex-col gap-1.5">
        {issues.map((i) => (
          <li key={`${i.mode}-${i.fg}-${i.bg}`} className="text-muted-foreground text-xs leading-5">
            {t("contrast.item", {
              fg: t(`tokens.${i.fg}`),
              bg: t(`tokens.${i.bg}`),
              mode: t(`modes.${i.mode}`),
              ratio: i.ratio == null ? "?" : format.number(i.ratio, { maximumFractionDigits: 2 }),
              min: format.number(i.min, { maximumFractionDigits: 1 }),
            })}
          </li>
        ))}
      </ul>
    </div>
  );
}

function ShareTab({ theme, onImport }: { theme: Theme; onImport: (t: Theme) => void }) {
  const t = useTranslations("Admin.appearance.share");
  const [text, setText] = useState("");
  const [importError, setImportError] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  function runImport(src: string) {
    const res = importTheme(src);
    if ("error" in res) {
      setImportError(t(`errors.${res.error}`));
      return;
    }
    setImportError(null);
    setText("");
    onImport(res.theme);
    toast.success(t("imported"));
  }

  function download() {
    const blob = new Blob([exportTheme(theme)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${theme.name.trim().toLowerCase().replace(/[^a-z0-9]+/g, "-") || "theme"}.monochord-theme.json`;
    a.click();
    URL.revokeObjectURL(url);
  }

  async function copyCss() {
    try {
      await navigator.clipboard.writeText(exportThemeCss(theme));
      toast.success(t("copied"));
    } catch {
      toast.error(t("copyFailed"));
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="bg-card flex flex-col gap-3 rounded-xl border p-4 sm:p-6">
        <h3 className="text-sm font-semibold">{t("exportTitle")}</h3>
        <p className="text-muted-foreground text-sm leading-6">{t("exportBody")}</p>
        <div className="flex flex-col gap-2 sm:flex-row">
          <Button type="button" variant="outline" onClick={download} className="pointer-coarse:h-11">
            <Download aria-hidden />
            {t("downloadJson")}
          </Button>
          <Button type="button" variant="outline" onClick={() => void copyCss()} className="pointer-coarse:h-11">
            {t("copyCss")}
          </Button>
        </div>
      </div>
      <div className="bg-card flex flex-col gap-3 rounded-xl border p-4 sm:p-6">
        <h3 className="text-sm font-semibold">{t("importTitle")}</h3>
        <p className="text-muted-foreground text-sm leading-6">{t("importBody")}</p>
        <Label htmlFor="theme-import" className="sr-only">
          {t("importLabel")}
        </Label>
        <textarea
          id="theme-import"
          value={text}
          onChange={(e) => setText(e.target.value)}
          rows={6}
          spellCheck={false}
          placeholder={":root {\n  --primary: oklch(0.55 0.2 260);\n}"}
          aria-invalid={!!importError || undefined}
          aria-describedby={importError ? "theme-import-error" : undefined}
          className="border-input focus-visible:border-ring focus-visible:ring-ring/50 dark:bg-input/30 min-h-32 w-full min-w-0 rounded-lg border bg-transparent px-3 py-2 font-mono text-xs outline-none focus-visible:ring-3"
        />
        {importError && (
          <p id="theme-import-error" role="alert" className="text-destructive text-sm">
            {importError}
          </p>
        )}
        <div className="flex flex-col gap-2 sm:flex-row">
          <Button type="button" onClick={() => runImport(text)} disabled={!text.trim()} className="pointer-coarse:h-11">
            {t("importButton")}
          </Button>
          <Button type="button" variant="outline" onClick={() => fileRef.current?.click()} className="pointer-coarse:h-11">
            <Upload aria-hidden />
            {t("importFile")}
          </Button>
          <input
            ref={fileRef}
            type="file"
            accept=".json,.css,application/json,text/css,text/plain"
            className="sr-only"
            tabIndex={-1}
            aria-hidden
            onChange={async (e) => {
              const file = e.target.files?.[0];
              e.target.value = "";
              if (!file) return;
              if (file.size > 200_000) {
                setImportError(t("errors.tooBig"));
                return;
              }
              runImport(await file.text());
            }}
          />
        </div>
      </div>
    </div>
  );
}
