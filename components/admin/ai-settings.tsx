"use client";

import { useState, useTransition } from "react";
import { useFormatter, useTranslations } from "next-intl";
import { toast } from "sonner";

import {
  runAiJobAction,
  saveAiKeyAction,
  saveAiSettingsAction,
  saveAiUsageAction,
  testAiAction,
  type AdminErrorCode,
} from "@/app/(app)/admin/actions";
import { RelativeTime } from "@/components/achordion/relative-time";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  AI_FREQUENCIES,
  AI_PROVIDERS,
  DEFAULT_MODELS,
  SUGGESTED_CLAUDE_MODELS,
  priceOf,
  providerNeedsBaseUrl,
  providerNeedsKey,
  type AiErrorCode,
  type AiFrequency,
  type AiProvider,
  type AiSettings,
  type AiUsageSettings,
} from "@/lib/ai/core";
import { cn } from "@/lib/utils";

import { SELECT } from "./form-classes";

/** Empty input → null, else a non-negative number. */
function num(raw: string): number | null {
  const v = raw.trim().replace(",", ".");
  if (!v) return null;
  const n = Number(v);
  return Number.isFinite(n) && n >= 0 ? n : null;
}

function Switch({
  id,
  checked,
  onChange,
  disabled,
  label,
}: {
  id: string;
  checked: boolean;
  onChange: (v: boolean) => void;
  disabled?: boolean;
  label: string;
}) {
  return (
    <button
      id={id}
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={cn(
        "focus-visible:ring-ring relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors outline-none focus-visible:ring-2 focus-visible:ring-offset-2 disabled:opacity-50 pointer-coarse:h-7 pointer-coarse:w-[3.25rem]",
        "pointer-coarse:before:absolute pointer-coarse:before:-inset-2",
        checked ? "bg-primary" : "bg-input",
      )}
    >
      <span
        aria-hidden
        className={cn(
          "bg-background inline-block size-5 rounded-full shadow transition-transform pointer-coarse:size-6",
          checked ? "translate-x-[1.375rem] pointer-coarse:translate-x-[1.625rem]" : "translate-x-0.5",
        )}
      />
    </button>
  );
}

// ── Provider, key, budget ──────────────────────────────────────────────

export function AiProviderForm({
  initial,
  hasKey: initialHasKey,
  keyFromEnv,
  problem,
  database,
}: {
  initial: AiSettings;
  hasKey: boolean;
  keyFromEnv: boolean;
  problem: AiErrorCode | null;
  database: boolean;
}) {
  const t = useTranslations("Admin.ai.provider");
  const tAi = useTranslations("Admin.ai");
  const tErr = useTranslations("Admin.errors");
  const [provider, setProvider] = useState<AiProvider>(initial.provider);
  const [baseUrl, setBaseUrl] = useState(initial.baseUrl ?? "");
  const [model, setModel] = useState(initial.defaultModel ?? "");
  const [budget, setBudget] = useState(initial.monthlyBudgetUsd?.toString() ?? "");
  const [tokenCap, setTokenCap] = useState(initial.monthlyTokenCap?.toString() ?? "");
  const [priceIn, setPriceIn] = useState(initial.customPrice?.input.toString() ?? "");
  const [priceOut, setPriceOut] = useState(initial.customPrice?.output.toString() ?? "");
  const [key, setKey] = useState("");
  const [hasKey, setHasKey] = useState(initialHasKey);
  const [error, setError] = useState<AdminErrorCode | null>(null);
  const [pending, startTransition] = useTransition();

  const effectiveModel = model.trim() || DEFAULT_MODELS[provider] || "";
  const knownPrice = effectiveModel ? priceOf(effectiveModel, null) : null;
  const suggestions =
    provider === "anthropic"
      ? [...SUGGESTED_CLAUDE_MODELS]
      : provider === "gateway"
        ? SUGGESTED_CLAUDE_MODELS.map((m) => `anthropic/${m}`)
        : [];

  function save() {
    setError(null);
    startTransition(async () => {
      if (!keyFromEnv && key.trim()) {
        const k = await saveAiKeyAction(key.trim());
        if (!k.ok) {
          setError(k.error);
          return;
        }
        setHasKey(true);
        setKey("");
      }
      const pin = num(priceIn);
      const pout = num(priceOut);
      const cap = num(tokenCap);
      const res = await saveAiSettingsAction({
        provider,
        baseUrl: providerNeedsBaseUrl(provider) ? baseUrl.trim() || null : null,
        defaultModel: model.trim() || null,
        monthlyBudgetUsd: num(budget),
        monthlyTokenCap: cap === null ? null : Math.round(cap),
        customPrice: pin !== null && pout !== null ? { input: pin, output: pout } : null,
      });
      if (!res.ok) {
        setError(res.error);
        return;
      }
      toast.success(t("saved"));
    });
  }

  function removeKey() {
    setError(null);
    startTransition(async () => {
      const res = await saveAiKeyAction(null);
      if (!res.ok) setError(res.error);
      else setHasKey(false);
    });
  }

  function test() {
    setError(null);
    startTransition(async () => {
      const res = await testAiAction();
      if (!res.ok) {
        setError(res.error);
        return;
      }
      const v = res.value;
      if (v.status === "ok") toast.success(t("testOk"));
      else if (v.status === "budget") toast.error(tAi(`budget.${v.reason}`));
      else toast.error(tAi(`errors.${v.error}`));
    });
  }

  return (
    <form
      className="bg-card flex max-w-2xl flex-col gap-5 rounded-xl border p-4 sm:p-6"
      onSubmit={(e) => {
        e.preventDefault();
        save();
      }}
    >
      {!database && (
        <p role="status" className="text-destructive text-sm">
          {tAi("errors.noDatabase")}
        </p>
      )}
      {problem && database && (
        <p role="status" className="text-muted-foreground bg-muted rounded-lg px-3 py-2 text-sm">
          {tAi(`errors.${problem}`)}
        </p>
      )}

      <div className="flex flex-col gap-2">
        <Label htmlFor="ai-provider">{t("providerLabel")}</Label>
        <select
          id="ai-provider"
          className={SELECT}
          value={provider}
          onChange={(e) => setProvider(e.target.value as AiProvider)}
        >
          {AI_PROVIDERS.map((p) => (
            <option key={p} value={p}>
              {t(`providers.${p}`)}
            </option>
          ))}
        </select>
        <p className="text-muted-foreground text-xs leading-5">{t(`providerHelp.${provider}`)}</p>
      </div>

      {providerNeedsBaseUrl(provider) && (
        <div className="flex flex-col gap-2">
          <Label htmlFor="ai-base-url">{t("baseUrlLabel")}</Label>
          <Input
            id="ai-base-url"
            inputMode="url"
            autoComplete="off"
            spellCheck={false}
            placeholder="http://localhost:11434/v1"
            value={baseUrl}
            onChange={(e) => setBaseUrl(e.target.value)}
          />
        </div>
      )}

      <div className="flex flex-col gap-2">
        <Label htmlFor="ai-key">
          {providerNeedsKey(provider) ? t("keyLabel") : t("keyOptionalLabel")}
        </Label>
        <div className="flex flex-col gap-2 sm:flex-row">
          <Input
            id="ai-key"
            type="password"
            autoComplete="off"
            spellCheck={false}
            value={key}
            placeholder={hasKey ? t("keySet") : ""}
            onChange={(e) => setKey(e.target.value)}
            disabled={keyFromEnv}
            aria-invalid={error === "badAiKey" || undefined}
            aria-describedby="ai-key-help"
          />
          {hasKey && !keyFromEnv && (
            <Button
              type="button"
              variant="outline"
              className="pointer-coarse:h-11"
              disabled={pending}
              onClick={removeKey}
            >
              {t("keyRemove")}
            </Button>
          )}
        </div>
        <p id="ai-key-help" className="text-muted-foreground text-xs leading-5">
          {keyFromEnv ? t("keyFromEnv", { name: "AI_API_KEY" }) : t("keyHelp")}
        </p>
      </div>

      <div className="flex flex-col gap-2">
        <Label htmlFor="ai-model">{t("modelLabel")}</Label>
        <Input
          id="ai-model"
          list="ai-model-suggestions"
          autoComplete="off"
          spellCheck={false}
          value={model}
          placeholder={DEFAULT_MODELS[provider] ?? t("modelRequired")}
          onChange={(e) => setModel(e.target.value)}
        />
        <datalist id="ai-model-suggestions">
          {suggestions.map((m) => (
            <option key={m} value={m} />
          ))}
        </datalist>
        <p className="text-muted-foreground text-xs leading-5">
          {knownPrice
            ? t("modelPrice", { input: knownPrice.input, output: knownPrice.output })
            : t("modelHelp")}
        </p>
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <div className="flex min-w-0 flex-col gap-2">
          <Label htmlFor="ai-budget">{t("budgetLabel")}</Label>
          <Input
            id="ai-budget"
            inputMode="decimal"
            value={budget}
            placeholder={t("none")}
            onChange={(e) => setBudget(e.target.value)}
          />
          <p className="text-muted-foreground text-xs leading-5">{t("budgetHelp")}</p>
        </div>
        <div className="flex min-w-0 flex-col gap-2">
          <Label htmlFor="ai-token-cap">{t("tokenCapLabel")}</Label>
          <Input
            id="ai-token-cap"
            inputMode="numeric"
            value={tokenCap}
            placeholder={t("none")}
            onChange={(e) => setTokenCap(e.target.value)}
          />
          <p className="text-muted-foreground text-xs leading-5">{t("tokenCapHelp")}</p>
        </div>
      </div>

      {!knownPrice && (
        <fieldset className="flex flex-col gap-2">
          <legend className="text-sm font-medium">{t("customPriceLabel")}</legend>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Input
              aria-label={t("customPriceInput")}
              inputMode="decimal"
              value={priceIn}
              placeholder={t("customPriceInput")}
              onChange={(e) => setPriceIn(e.target.value)}
            />
            <Input
              aria-label={t("customPriceOutput")}
              inputMode="decimal"
              value={priceOut}
              placeholder={t("customPriceOutput")}
              onChange={(e) => setPriceOut(e.target.value)}
            />
          </div>
          <p className="text-muted-foreground text-xs leading-5">{t("customPriceHelp")}</p>
        </fieldset>
      )}

      {error && (
        <p role="alert" className="text-destructive text-sm">
          {tErr(error)}
        </p>
      )}

      <div className="flex flex-col gap-2 sm:flex-row">
        <Button type="submit" disabled={pending} className="pointer-coarse:h-11">
          {t("save")}
        </Button>
        <Button
          type="button"
          variant="outline"
          disabled={pending || !!problem}
          onClick={test}
          className="pointer-coarse:h-11"
        >
          {t("test")}
        </Button>
      </div>
    </form>
  );
}

// ── One usage ──────────────────────────────────────────────────────────

export function AiUsageCard({
  usage,
  defaultModel,
  configured,
  monthCost,
}: {
  usage: {
    id: string;
    planned: boolean;
    settings: AiUsageSettings;
    hasJob: boolean;
    running: boolean;
    lastRun: number | null;
    lastCall: { ts: number; ok: boolean; error: string | null } | null;
    month: { inputTokens: number; outputTokens: number; calls: number };
  };
  defaultModel: string | null;
  configured: boolean;
  monthCost: string;
}) {
  const t = useTranslations("Admin.ai");
  const tErr = useTranslations("Admin.errors");
  const format = useFormatter();
  const s = usage.settings;
  const [enabled, setEnabled] = useState(s.enabled);
  const [model, setModel] = useState(s.model ?? "");
  const [cap, setCap] = useState(String(s.monthlyTokenCap));
  const [perRun, setPerRun] = useState(String(s.maxCallsPerRun));
  const [frequency, setFrequency] = useState<AiFrequency>(s.frequency);
  const [error, setError] = useState<AdminErrorCode | null>(null);
  const [pending, startTransition] = useTransition();
  const locked = usage.planned;
  const base = `ai-usage-${usage.id}`;
  const used = usage.month.inputTokens + usage.month.outputTokens;

  function save(nextEnabled = enabled) {
    setError(null);
    startTransition(async () => {
      const res = await saveAiUsageAction(usage.id, {
        enabled: nextEnabled,
        model: model.trim() || null,
        monthlyTokenCap: Math.round(num(cap) ?? s.monthlyTokenCap),
        maxCallsPerRun: Math.max(1, Math.round(num(perRun) ?? s.maxCallsPerRun)),
        frequency,
      });
      if (!res.ok) setError(res.error);
      else toast.success(t("usageSaved"));
    });
  }

  function runNow() {
    startTransition(async () => {
      const res = await runAiJobAction(usage.id);
      if (!res.ok) setError(res.error);
      else if (res.value === "started") toast.success(t("run.started"));
      else toast.error(t(`run.${res.value}`));
    });
  }

  return (
    <article
      aria-labelledby={`${base}-title`}
      className={cn("bg-card flex h-full min-w-0 flex-col gap-4 overflow-hidden rounded-xl border p-4", locked && "opacity-70")}
    >
      <div className="flex min-w-0 items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 id={`${base}-title`} className="flex flex-wrap items-center gap-2 font-medium">
            {t(`usages.${usage.id}.name`)}
            {locked && (
              <span className="bg-muted text-muted-foreground rounded-full px-2 py-0.5 text-xs font-normal">
                {t("planned")}
              </span>
            )}
          </h3>
          <p className="text-muted-foreground mt-1 text-sm leading-6">{t(`usages.${usage.id}.description`)}</p>
        </div>
        <Switch
          id={`${base}-enabled`}
          label={t("enable", { name: t(`usages.${usage.id}.name`) })}
          checked={enabled}
          disabled={locked || pending}
          onChange={(v) => {
            setEnabled(v);
            save(v);
          }}
        />
      </div>

      <p className="text-muted-foreground text-xs leading-5 tabular-nums">
        {t("usageMonth", {
          tokens: format.number(used),
          cap: format.number(s.monthlyTokenCap),
          cost: monthCost,
          calls: usage.month.calls,
        })}
        {usage.lastRun !== null && (
          <>
            {" · "}
            {t("lastRun")} <RelativeTime value={Math.floor(usage.lastRun / 1000)} />
          </>
        )}
        {usage.lastCall && !usage.lastCall.ok && usage.lastCall.error && (
          <>
            {" · "}
            <span className="text-destructive">{t(`errors.${usage.lastCall.error as AiErrorCode}`)}</span>
          </>
        )}
      </p>

      <details className="group">
        <summary className="text-sm font-medium underline-offset-4 hover:underline pointer-coarse:py-2">
          {t("settingsToggle")}
        </summary>
        <form
          className="mt-3 flex flex-col gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            save();
          }}
        >
          <div className="flex flex-col gap-1.5">
            <Label htmlFor={`${base}-model`}>{t("usageModel")}</Label>
            <Input
              id={`${base}-model`}
              list="ai-model-suggestions"
              autoComplete="off"
              spellCheck={false}
              value={model}
              disabled={locked}
              placeholder={defaultModel ?? ""}
              onChange={(e) => setModel(e.target.value)}
            />
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div className="flex min-w-0 flex-col gap-1.5">
              <Label htmlFor={`${base}-cap`}>{t("usageCap")}</Label>
              <Input
                id={`${base}-cap`}
                inputMode="numeric"
                value={cap}
                disabled={locked}
                onChange={(e) => setCap(e.target.value)}
              />
            </div>
            {/* Usages without a background job run on demand: no batch size, no frequency. */}
            {usage.hasJob && (
            <>
            <div className="flex min-w-0 flex-col gap-1.5">
              <Label htmlFor={`${base}-per-run`}>{t("usagePerRun")}</Label>
              <Input
                id={`${base}-per-run`}
                inputMode="numeric"
                value={perRun}
                disabled={locked}
                onChange={(e) => setPerRun(e.target.value)}
              />
            </div>
            <div className="flex min-w-0 flex-col gap-1.5">
              <Label htmlFor={`${base}-frequency`}>{t("usageFrequency")}</Label>
              <select
                id={`${base}-frequency`}
                className={SELECT}
                value={frequency}
                disabled={locked}
                onChange={(e) => setFrequency(e.target.value as AiFrequency)}
              >
                {AI_FREQUENCIES.map((f) => (
                  <option key={f} value={f}>
                    {t(`frequencies.${f}`)}
                  </option>
                ))}
              </select>
            </div>
            </>
            )}
          </div>
          {error && (
            <p role="alert" className="text-destructive text-sm">
              {tErr(error)}
            </p>
          )}
          <div className="flex flex-col gap-2 sm:flex-row">
            <Button type="submit" variant="outline" disabled={locked || pending} className="pointer-coarse:h-11">
              {t("usageSave")}
            </Button>
            {usage.hasJob && (
              <Button
                type="button"
                variant="outline"
                disabled={!configured || !enabled || usage.running || pending}
                onClick={runNow}
                className="pointer-coarse:h-11"
              >
                {usage.running ? t("run.running") : t("run.now")}
              </Button>
            )}
          </div>
        </form>
      </details>
    </article>
  );
}
