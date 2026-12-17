import "server-only";

import { createHash } from "node:crypto";

import { createAnthropic } from "@ai-sdk/anthropic";
import { createGoogle } from "@ai-sdk/google";
import { createMistral } from "@ai-sdk/mistral";
import { createOpenAI } from "@ai-sdk/openai";
import { createOpenAICompatible } from "@ai-sdk/openai-compatible";
import {
  APICallError,
  NoObjectGeneratedError,
  NoOutputGeneratedError,
  Output,
  RetryError,
  createGateway,
  generateText,
  type LanguageModel,
} from "ai";
import type { z } from "zod";

import { getDb } from "@/lib/db";
import { aiTotalsSince, logAiUsage, pruneAiUsage } from "@/lib/db/ai-usage-store";
import { createKvStore } from "@/lib/db/kv-store";
import { displayTimeZone } from "@/lib/display-timezone";
import { ensureInstanceEnv } from "@/lib/instance-config";
import { getSetting, setSetting } from "@/lib/settings";

import {
  DEFAULT_AI_SETTINGS,
  DEFAULT_MODELS,
  aiSettingsSchema,
  aiUsageKey,
  aiUsageSettingsSchema,
  checkBudget,
  costMicroUsd,
  cacheMaterial,
  defaultUsageSettings,
  errorCodeOfStatus,
  monthStartMs,
  priceOf,
  providerNeedsBaseUrl,
  providerNeedsKey,
  resolveModel,
  usageDef,
  type AiErrorCode,
  type AiProvider,
  type AiSettings,
  type AiUsageSettings,
  type BudgetVerdict,
} from "./core";

/**
 * Monochord's single door to an AI model (Vercel AI SDK). Optional: with
 * no key (and no local OpenAI-compatible server) every call answers
 * `noKey` and callers keep their non-AI fallback.
 *
 * `runAi()` checks, in order: provider configured → usage enabled →
 * response cache → monthly budget; then calls, logs the tokens and cost
 * in `ai_usage`, and caches the answer. It never throws.
 *
 * Only background jobs and owner actions call it. Never call it from a
 * page render or a public route: a visitor must not be able to spend
 * the owner's budget.
 */

// ── Settings ───────────────────────────────────────────────────────────

export function getAiSettings(): AiSettings {
  return getSetting("ai", aiSettingsSchema, DEFAULT_AI_SETTINGS);
}

export function saveAiSettings(value: AiSettings): boolean {
  return setSetting("ai", value);
}

export function getUsageSettings(id: string): AiUsageSettings | null {
  const def = usageDef(id);
  if (!def) return null;
  const s = getSetting(aiUsageKey(id), aiUsageSettingsSchema, defaultUsageSettings(def));
  // A planned usage can't be on, whatever the stored value says.
  return def.planned ? { ...s, enabled: false } : s;
}

export function saveUsageSettings(id: string, value: AiUsageSettings): boolean {
  return setSetting(aiUsageKey(id), value);
}

/** The key, from AI_API_KEY or instance.json (`aiKey`). Never sent to the browser. */
function aiKey(): string | null {
  ensureInstanceEnv();
  return process.env.AI_API_KEY?.trim() || null;
}

export function hasAiKey(): boolean {
  return !!aiKey();
}

/** Why the provider can't be used right now, or null when it can. */
export function providerProblem(s: AiSettings = getAiSettings()): AiErrorCode | null {
  if (providerNeedsKey(s.provider) && !aiKey()) return "noKey";
  if (providerNeedsBaseUrl(s.provider) && !s.baseUrl) return "noBaseUrl";
  return null;
}

/** True when AI can run at all (provider and key in place). */
export function isAiConfigured(): boolean {
  return providerProblem() === null;
}

function languageModel(provider: AiProvider, model: string, s: AiSettings): LanguageModel {
  const apiKey = aiKey() ?? undefined;
  switch (provider) {
    case "anthropic":
      return createAnthropic({ apiKey })(model);
    case "openai":
      return createOpenAI({ apiKey })(model);
    case "google":
      return createGoogle({ apiKey })(model);
    case "mistral":
      return createMistral({ apiKey })(model);
    case "gateway":
      return createGateway({ apiKey })(model);
    case "openai-compatible":
      return createOpenAICompatible({
        name: "custom",
        baseURL: s.baseUrl ?? "",
        apiKey,
      })(model);
  }
}

// ── Running ────────────────────────────────────────────────────────────

export type AiResult<T> =
  | { status: "ok"; value: T; cached: boolean }
  | { status: "budget"; reason: Exclude<BudgetVerdict, "ok"> }
  | { status: "error"; error: AiErrorCode };

export interface AiRequest<S extends z.ZodType> {
  /** Usage id from `AI_USAGES`. */
  usage: string;
  /** Bump when the prompt or schema changes: old cached answers stop matching. */
  promptVersion: number;
  system: string;
  prompt: string;
  /** Shape of the answer; validated before it is returned or cached. */
  schema: S;
  /** Skip the usage's own settings (the admin's key test). */
  force?: { model?: string };
}

const CACHE_STORE = "ai-responses";
const TIMEOUT_MS = 60_000;

function hash(material: string): string {
  return createHash("sha256").update(material).digest("hex");
}

function errorCode(err: unknown): AiErrorCode {
  const inner = RetryError.isInstance(err) ? err.lastError : err;
  if (APICallError.isInstance(inner)) return errorCodeOfStatus(inner.statusCode);
  if (NoObjectGeneratedError.isInstance(inner) || NoOutputGeneratedError.isInstance(inner)) {
    return "badOutput";
  }
  if (inner instanceof Error && (inner.name === "TimeoutError" || inner.name === "AbortError")) {
    return "timeout";
  }
  return "upstream";
}

/** This month's spend, for the budget check and the admin counter. */
export function monthSpend(usage?: string, now = Date.now()) {
  const db = getDb();
  const since = monthStartMs(now, displayTimeZone());
  if (!db) return null;
  const all = aiTotalsSince(db.sqlite, since);
  const one = usage ? aiTotalsSince(db.sqlite, since, usage) : all;
  return {
    since,
    costMicroUsd: all.costMicroUsd,
    tokens: all.inputTokens + all.outputTokens,
    usageTokens: one.inputTokens + one.outputTokens,
  };
}

export async function runAi<S extends z.ZodType>(req: AiRequest<S>): Promise<AiResult<z.infer<S>>> {
  const settings = getAiSettings();
  const problem = providerProblem(settings);
  if (problem) return { status: "error", error: problem };

  const def = usageDef(req.usage);
  const usageSettings = getUsageSettings(req.usage);
  const isTest = req.usage === "test";
  if (!isTest && (!def || !usageSettings)) return { status: "error", error: "unknownUsage" };
  if (!isTest && !usageSettings!.enabled) return { status: "error", error: "disabled" };

  const model =
    req.force?.model ??
    (usageSettings
      ? resolveModel(usageSettings, settings)
      : (settings.defaultModel ?? DEFAULT_MODELS[settings.provider]));
  if (!model) return { status: "error", error: "noModel" };

  // Every call is logged and budgeted: without the database there's no
  // way to keep the owner under their cap, so nothing runs.
  const db = getDb();
  if (!db) return { status: "error", error: "noDatabase" };

  const key = hash(
    cacheMaterial({
      usage: req.usage,
      promptVersion: req.promptVersion,
      provider: settings.provider,
      model,
      system: req.system,
      prompt: req.prompt,
    }),
  );
  const cache = createKvStore(db.sqlite, CACHE_STORE);
  const base = { usage: req.usage, provider: settings.provider, model };

  if (!isTest) {
    try {
      const hit = cache.mget([key])[0];
      if (hit !== null) {
        const parsed = req.schema.safeParse(JSON.parse(hit));
        if (parsed.success) {
          logAiUsage(db.sqlite, {
            ...base,
            ts: Date.now(),
            inputTokens: 0,
            outputTokens: 0,
            cacheReadTokens: 0,
            costMicroUsd: 0,
            ok: true,
            cached: true,
          });
          return { status: "ok", value: parsed.data, cached: true };
        }
      }
    } catch (err) {
      console.warn("[ai] couldn't read the response cache:", err);
    }
  }

  const spend = monthSpend(req.usage);
  if (spend && usageSettings) {
    const verdict = checkBudget(spend, settings, usageSettings);
    if (verdict !== "ok") return { status: "budget", reason: verdict };
  } else if (spend && isTest) {
    const verdict = checkBudget(spend, settings, { monthlyTokenCap: Number.MAX_SAFE_INTEGER });
    if (verdict !== "ok") return { status: "budget", reason: verdict };
  }

  try {
    const result = await generateText({
      model: languageModel(settings.provider, model, settings),
      system: req.system,
      prompt: req.prompt,
      output: Output.object({ schema: req.schema }),
      maxOutputTokens: def?.maxOutputTokens ?? 200,
      maxRetries: 2,
      abortSignal: AbortSignal.timeout(TIMEOUT_MS),
    });
    const u = result.usage;
    const tokens = {
      inputTokens: u.inputTokens ?? 0,
      outputTokens: u.outputTokens ?? 0,
      cacheReadTokens: u.inputTokenDetails?.cacheReadTokens ?? 0,
      cacheWriteTokens: u.inputTokenDetails?.cacheWriteTokens ?? 0,
    };
    logAiUsage(db.sqlite, {
      ...base,
      ts: Date.now(),
      ...tokens,
      costMicroUsd: costMicroUsd(tokens, priceOf(model, settings.customPrice)),
      ok: true,
    });
    const value = result.output as z.infer<S>;
    if (!isTest && def && def.cacheDays > 0) {
      try {
        cache.set(key, JSON.stringify(value), def.cacheDays * 24 * 3600);
      } catch (err) {
        console.warn("[ai] couldn't cache the answer:", err);
      }
    }
    return { status: "ok", value, cached: false };
  } catch (err) {
    const code = errorCode(err);
    // Details go to the log only; the admin sees the code.
    console.warn(`[ai] ${req.usage} call failed (${code}):`, err instanceof Error ? err.message : err);
    try {
      logAiUsage(db.sqlite, {
        ...base,
        ts: Date.now(),
        inputTokens: 0,
        outputTokens: 0,
        cacheReadTokens: 0,
        costMicroUsd: 0,
        ok: false,
        error: code,
      });
    } catch {
      /* the log is best effort */
    }
    return { status: "error", error: code };
  }
}

/** Drop usage rows older than 13 months. Called with the daily backup's cadence. */
export function pruneAiLog(): void {
  try {
    const db = getDb();
    if (db) pruneAiUsage(db.sqlite);
  } catch (err) {
    console.warn("[ai] couldn't prune the usage log:", err);
  }
}
