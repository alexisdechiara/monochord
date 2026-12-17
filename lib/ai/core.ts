/**
 * Pure rules of Monochord's optional AI: providers, prices, the owner's
 * settings (one global block + one per usage), the budget check and the
 * response-cache key. No I/O: unit-tested in `lib/ai/core.test.ts`, and
 * safe to import from client components (the admin form).
 *
 * The rule the rest of the code relies on: a visitor never triggers a
 * call. Usages run in background jobs or from an owner button; pages
 * only read stored results.
 */
import { z } from "zod";

import { localMidnight, zoneOffset } from "../stats-history.ts";

// ── Providers ──────────────────────────────────────────────────────────

/**
 * Providers the AI SDK talks to. `openai-compatible` covers Ollama,
 * LM Studio, OpenRouter… through a base URL (no key needed for a local
 * server). `gateway` is the Vercel AI Gateway (model ids `vendor/model`).
 */
export const AI_PROVIDERS = [
  "anthropic",
  "openai",
  "google",
  "mistral",
  "gateway",
  "openai-compatible",
] as const;
export type AiProvider = (typeof AI_PROVIDERS)[number];

/** Default model per provider, when the owner hasn't typed one. Null: the owner must choose. */
export const DEFAULT_MODELS: Record<AiProvider, string | null> = {
  anthropic: "claude-haiku-5-5",
  gateway: "anthropic/claude-haiku-5-5",
  openai: null,
  google: null,
  mistral: null,
  "openai-compatible": null,
};

/** Whether the provider needs a key (a local OpenAI-compatible server usually doesn't). */
export const providerNeedsKey = (p: AiProvider) => p !== "openai-compatible";

/** Whether the provider needs a base URL. */
export const providerNeedsBaseUrl = (p: AiProvider) => p === "openai-compatible";

// ── Prices ─────────────────────────────────────────────────────────────

/** US dollars per million tokens. */
export interface ModelPrice {
  input: number;
  output: number;
  /** Cache reads; defaults to a tenth of `input`. */
  cacheRead?: number;
}

/**
 * Published Anthropic prices (17 Dec 2026). Other providers' models are
 * priced by the owner (`customPrice`) or counted in tokens only. Edit
 * here when prices change: the counter re-reads this table, past rows
 * keep the cost they were logged with.
 */
export const MODEL_PRICES: Record<string, ModelPrice> = {
  "claude-haiku-5-5": { input: 0.1, output: 0.5, cacheRead: 0.01 },
  "claude-sonnet-5-5": { input: 2, output: 10, cacheRead: 0.1 },
  "claude-opus-5-5": { input: 4, output: 20, cacheRead: 0.2 },
  "claude-fable-5-2": { input: 8, output: 40, cacheRead: 0.2 },
  "claude-sonnet-5": { input: 2, output: 10 },
  "claude-opus-5": { input: 5, output: 25 },
  "claude-haiku-4-5": { input: 1, output: 5 },
};

/** Claude models offered in the admin's model list (Anthropic and the gateway). */
export const SUGGESTED_CLAUDE_MODELS = ["claude-haiku-5-5", "claude-sonnet-5-5", "claude-opus-5-5"] as const;

/** Price of a model: the table (a gateway `vendor/` prefix is ignored), else the owner's custom price. */
export function priceOf(model: string, custom?: ModelPrice | null): ModelPrice | null {
  const bare = model.includes("/") ? model.slice(model.indexOf("/") + 1) : model;
  return MODEL_PRICES[bare] ?? custom ?? null;
}

export interface TokenCounts {
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens?: number;
  cacheWriteTokens?: number;
}

/**
 * Cost of a call in millionths of a dollar (integer). `inputTokens` is
 * the total input, cached reads included. Cache writes cost 1.25× input.
 * Unknown price → 0 (tokens are still counted).
 */
export function costMicroUsd(t: TokenCounts, price: ModelPrice | null): number {
  if (!price) return 0;
  const read = Math.max(0, t.cacheReadTokens ?? 0);
  const write = Math.max(0, t.cacheWriteTokens ?? 0);
  const plain = Math.max(0, t.inputTokens - read - write);
  const dollarsPerM =
    plain * price.input +
    write * price.input * 1.25 +
    read * (price.cacheRead ?? price.input / 10) +
    Math.max(0, t.outputTokens) * price.output;
  // tokens × $/M = µ$
  return Math.round(dollarsPerM);
}

// ── Usages ─────────────────────────────────────────────────────────────

export const AI_FREQUENCIES = ["manual", "daily", "weekly", "monthly"] as const;
export type AiFrequency = (typeof AI_FREQUENCIES)[number];

export const FREQUENCY_MS: Record<Exclude<AiFrequency, "manual">, number> = {
  daily: 24 * 3600 * 1000,
  weekly: 7 * 24 * 3600 * 1000,
  monthly: 30 * 24 * 3600 * 1000,
};

export interface AiUsageDef {
  /** Kept in settings keys and the usage log: never rename. */
  id: string;
  /** Not built yet: listed in /admin so the owner sees what's coming, can't be turned on. */
  planned?: boolean;
  defaults: { monthlyTokenCap: number; maxCallsPerRun: number; frequency: AiFrequency };
  /** Ceiling on one answer's length. */
  maxOutputTokens: number;
  /** How long a cached answer stays valid, days. */
  cacheDays: number;
}

/**
 * Every usage, in display order. Names and descriptions live in the
 * `Admin.ai.usages.<id>` messages. Adding one: append here, add its
 * messages, register its job with `registerAiJob()` (`lib/ai/jobs.ts`).
 */
export const AI_USAGES: readonly AiUsageDef[] = [
  {
    id: "lyricsThemes",
    defaults: { monthlyTokenCap: 1_000_000, maxCallsPerRun: 30, frequency: "weekly" },
    maxOutputTokens: 400,
    cacheDays: 365,
  },
  {
    id: "clusterNames",
    planned: true,
    defaults: { monthlyTokenCap: 50_000, maxCallsPerRun: 1, frequency: "weekly" },
    maxOutputTokens: 800,
    cacheDays: 90,
  },
  {
    id: "artistBio",
    defaults: { monthlyTokenCap: 500_000, maxCallsPerRun: 20, frequency: "weekly" },
    maxOutputTokens: 500,
    cacheDays: 180,
  },
  {
    id: "historySearch",
    defaults: { monthlyTokenCap: 200_000, maxCallsPerRun: 1, frequency: "manual" },
    maxOutputTokens: 300,
    cacheDays: 30,
  },
  {
    id: "albumMood",
    defaults: { monthlyTokenCap: 500_000, maxCallsPerRun: 50, frequency: "weekly" },
    maxOutputTokens: 120,
    cacheDays: 365,
  },
  {
    id: "discoveryWhy",
    defaults: { monthlyTokenCap: 50_000, maxCallsPerRun: 1, frequency: "weekly" },
    maxOutputTokens: 800,
    cacheDays: 30,
  },
  {
    id: "listenerPortrait",
    // On demand from Admin › Instance ("Write with AI"): never cached, so
    // each click gives a new draft.
    defaults: { monthlyTokenCap: 20_000, maxCallsPerRun: 1, frequency: "manual" },
    maxOutputTokens: 400,
    cacheDays: 0,
  },
];

export type AiUsageId = string;

export function usageDef(id: string): AiUsageDef | undefined {
  return AI_USAGES.find((u) => u.id === id);
}

// ── Settings ───────────────────────────────────────────────────────────

const price = z.object({
  input: z.number().min(0).max(1000),
  output: z.number().min(0).max(1000),
});

/** Setting `ai`: the global block. The key itself is not here (instance.json / AI_API_KEY). */
export const aiSettingsSchema = z.object({
  provider: z.enum(AI_PROVIDERS),
  /** For `openai-compatible` (e.g. http://localhost:11434/v1 for Ollama). */
  baseUrl: z.string().trim().max(300).url().nullable(),
  /** Model used by usages that don't pick their own; null = provider default. */
  defaultModel: z.string().trim().min(1).max(120).nullable(),
  /** Hard stop for the month, US dollars; null = no dollar cap (tokens cap still applies). */
  monthlyBudgetUsd: z.number().min(0).max(10_000).nullable(),
  /** Hard stop for the month, tokens (input + output); null = none. */
  monthlyTokenCap: z.number().int().min(0).max(10_000_000_000).nullable(),
  /** Owner's price for a model not in `MODEL_PRICES`, $ per million tokens. */
  customPrice: price.nullable(),
});
export type AiSettings = z.infer<typeof aiSettingsSchema>;

export const DEFAULT_AI_SETTINGS: AiSettings = {
  provider: "anthropic",
  baseUrl: null,
  defaultModel: null,
  monthlyBudgetUsd: 2,
  monthlyTokenCap: null,
  customPrice: null,
};

/** Setting `ai.usage.<id>`. */
export const aiUsageSettingsSchema = z.object({
  enabled: z.boolean(),
  /** Null = the global default model. */
  model: z.string().trim().min(1).max(120).nullable(),
  monthlyTokenCap: z.number().int().min(0).max(10_000_000_000),
  maxCallsPerRun: z.number().int().min(1).max(1000),
  frequency: z.enum(AI_FREQUENCIES),
});
export type AiUsageSettings = z.infer<typeof aiUsageSettingsSchema>;

export const aiUsageKey = (id: string) => `ai.usage.${id}`;

export function defaultUsageSettings(def: AiUsageDef): AiUsageSettings {
  return { enabled: false, model: null, ...def.defaults };
}

/** The model a usage calls: its own, else the global default, else the provider's. */
export function resolveModel(usage: AiUsageSettings, global: AiSettings): string | null {
  return usage.model ?? global.defaultModel ?? DEFAULT_MODELS[global.provider];
}

// ── Budget ─────────────────────────────────────────────────────────────

export interface MonthSpend {
  /** All usages, this month. */
  costMicroUsd: number;
  tokens: number;
  /** This usage only, this month. */
  usageTokens: number;
}

export type BudgetVerdict = "ok" | "globalBudget" | "globalTokens" | "usageTokens";

/** Checked before every call (cached answers are free and skip it). */
export function checkBudget(
  spend: MonthSpend,
  global: Pick<AiSettings, "monthlyBudgetUsd" | "monthlyTokenCap">,
  usage: Pick<AiUsageSettings, "monthlyTokenCap">,
): BudgetVerdict {
  if (global.monthlyBudgetUsd !== null && spend.costMicroUsd >= global.monthlyBudgetUsd * 1_000_000) {
    return "globalBudget";
  }
  if (global.monthlyTokenCap !== null && spend.tokens >= global.monthlyTokenCap) return "globalTokens";
  if (spend.usageTokens >= usage.monthlyTokenCap) return "usageTokens";
  return "ok";
}

/** Start of the current month in the display time zone, unix ms. Budgets reset then. */
export function monthStartMs(nowMs: number, timeZone: string): number {
  const now = Math.floor(nowMs / 1000);
  const shifted = new Date((now + zoneOffset(now, timeZone)) * 1000);
  return localMidnight({ y: shifted.getUTCFullYear(), m: shifted.getUTCMonth() + 1, d: 1 }, timeZone) * 1000;
}

/** Whether a scheduled usage is due. Manual usages only run from the owner's button. */
export function isDue(frequency: AiFrequency, lastRunMs: number | null, nowMs: number): boolean {
  if (frequency === "manual") return false;
  if (lastRunMs === null) return true;
  return nowMs - lastRunMs >= FREQUENCY_MS[frequency];
}

// ── Response cache ─────────────────────────────────────────────────────

/**
 * What identifies an answer: usage, its prompt version, provider, model
 * and input. Changing the model or the prompt asks again. The caller
 * hashes the result (`lib/ai/index.ts`).
 */
export function cacheMaterial(parts: {
  usage: string;
  promptVersion: number;
  provider: AiProvider;
  model: string;
  system: string;
  prompt: string;
}): string {
  return JSON.stringify([
    parts.usage,
    parts.promptVersion,
    parts.provider,
    parts.model,
    parts.system,
    parts.prompt,
  ]);
}

// ── Errors ─────────────────────────────────────────────────────────────

/** Why a call didn't produce an answer; rendered through `Admin.ai.errors`. */
export type AiErrorCode =
  | "noKey"
  | "noModel"
  | "noBaseUrl"
  | "disabled"
  | "unknownUsage"
  | "noDatabase"
  | "auth"
  | "rateLimit"
  | "badOutput"
  | "timeout"
  | "upstream";

/** HTTP status of a provider error → our code. */
export function errorCodeOfStatus(status: number | undefined): AiErrorCode {
  if (status === 401 || status === 403) return "auth";
  if (status === 429) return "rateLimit";
  return "upstream";
}

/** Outcome of the admin's "test" button. */
export type AiTestOutcome =
  | { status: "ok" }
  | { status: "budget"; reason: Exclude<BudgetVerdict, "ok"> }
  | { status: "error"; error: AiErrorCode };
