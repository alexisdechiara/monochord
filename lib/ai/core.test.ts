// Run with: npm run test:unit   (node --test, native TypeScript)
import test from "node:test";
import assert from "node:assert/strict";

import {
  AI_USAGES,
  DEFAULT_AI_SETTINGS,
  aiSettingsSchema,
  aiUsageSettingsSchema,
  cacheMaterial,
  checkBudget,
  costMicroUsd,
  defaultUsageSettings,
  errorCodeOfStatus,
  isDue,
  monthStartMs,
  priceOf,
  resolveModel,
} from "./core.ts";

test("costMicroUsd prices plain, cached and output tokens", () => {
  const haiku = priceOf("claude-haiku-5-5");
  // 1M in at $0.10 + 1M out at $0.50 = $0.60
  assert.equal(costMicroUsd({ inputTokens: 1_000_000, outputTokens: 1_000_000 }, haiku), 600_000);
  // Cache reads at $0.01/M instead of $0.10/M.
  assert.equal(
    costMicroUsd({ inputTokens: 1_000_000, outputTokens: 0, cacheReadTokens: 1_000_000 }, haiku),
    10_000,
  );
  // Cache writes at 1.25× input.
  assert.equal(
    costMicroUsd({ inputTokens: 1_000_000, outputTokens: 0, cacheWriteTokens: 1_000_000 }, haiku),
    125_000,
  );
  assert.equal(costMicroUsd({ inputTokens: 500, outputTokens: 500 }, null), 0);
});

test("priceOf ignores a gateway vendor prefix and falls back to the custom price", () => {
  assert.deepEqual(priceOf("anthropic/claude-opus-5-5"), priceOf("claude-opus-5-5"));
  assert.equal(priceOf("llama3.2"), null);
  assert.deepEqual(priceOf("llama3.2", { input: 0, output: 0 }), { input: 0, output: 0 });
});

test("checkBudget stops on the dollar cap, then the token caps", () => {
  const usage = { monthlyTokenCap: 1000 };
  const spend = { costMicroUsd: 0, tokens: 0, usageTokens: 0 };
  assert.equal(checkBudget(spend, { monthlyBudgetUsd: 2, monthlyTokenCap: null }, usage), "ok");
  assert.equal(
    checkBudget({ ...spend, costMicroUsd: 2_000_000 }, { monthlyBudgetUsd: 2, monthlyTokenCap: null }, usage),
    "globalBudget",
  );
  assert.equal(
    checkBudget({ ...spend, tokens: 50 }, { monthlyBudgetUsd: null, monthlyTokenCap: 50 }, usage),
    "globalTokens",
  );
  assert.equal(
    checkBudget({ ...spend, usageTokens: 1000 }, { monthlyBudgetUsd: null, monthlyTokenCap: null }, usage),
    "usageTokens",
  );
  // A budget of 0 means "nothing at all".
  assert.equal(checkBudget(spend, { monthlyBudgetUsd: 0, monthlyTokenCap: null }, usage), "globalBudget");
});

test("monthStartMs is local midnight on the 1st", () => {
  // 17 Dec 2026 18:00 UTC → 1 Dec 2026 00:00 in Paris = 30 Nov 23:00 UTC.
  assert.equal(
    monthStartMs(Date.UTC(2026, 11, 17, 18), "Europe/Paris"),
    Date.UTC(2026, 10, 30, 23),
  );
  // 31 Dec 23:30 UTC is already January in Paris.
  assert.equal(
    monthStartMs(Date.UTC(2026, 11, 31, 23, 30), "Europe/Paris"),
    Date.UTC(2026, 11, 31, 23),
  );
  assert.equal(monthStartMs(Date.UTC(2026, 6, 4), "UTC"), Date.UTC(2026, 6, 1));
});

test("isDue: manual never, scheduled after its period", () => {
  const day = 24 * 3600 * 1000;
  assert.equal(isDue("manual", null, 0), false);
  assert.equal(isDue("daily", null, 0), true);
  assert.equal(isDue("daily", 0, day - 1), false);
  assert.equal(isDue("daily", 0, day), true);
  assert.equal(isDue("weekly", 0, 6 * day), false);
});

test("resolveModel: usage, then global default, then the provider's", () => {
  const usage = defaultUsageSettings(AI_USAGES[0]);
  assert.equal(resolveModel(usage, DEFAULT_AI_SETTINGS), "claude-haiku-5-5");
  assert.equal(resolveModel(usage, { ...DEFAULT_AI_SETTINGS, defaultModel: "claude-sonnet-5-5" }), "claude-sonnet-5-5");
  assert.equal(resolveModel({ ...usage, model: "claude-opus-5-5" }, DEFAULT_AI_SETTINGS), "claude-opus-5-5");
  assert.equal(resolveModel(usage, { ...DEFAULT_AI_SETTINGS, provider: "openai" }), null);
});

test("usages default to off, with unique ids, and parse", () => {
  const ids = AI_USAGES.map((u) => u.id);
  assert.equal(new Set(ids).size, ids.length);
  for (const u of AI_USAGES) {
    const s = defaultUsageSettings(u);
    assert.equal(s.enabled, false);
    assert.ok(aiUsageSettingsSchema.safeParse(s).success, u.id);
  }
  assert.ok(aiSettingsSchema.safeParse(DEFAULT_AI_SETTINGS).success);
  assert.equal(aiSettingsSchema.safeParse({ ...DEFAULT_AI_SETTINGS, provider: "nope" }).success, false);
  assert.equal(aiSettingsSchema.safeParse({ ...DEFAULT_AI_SETTINGS, baseUrl: "not a url" }).success, false);
});

test("cacheMaterial changes with the model and the prompt version", () => {
  const base = { usage: "u", promptVersion: 1, provider: "anthropic" as const, model: "m", system: "s", prompt: "p" };
  assert.notEqual(cacheMaterial(base), cacheMaterial({ ...base, model: "m2" }));
  assert.notEqual(cacheMaterial(base), cacheMaterial({ ...base, promptVersion: 2 }));
  assert.equal(cacheMaterial(base), cacheMaterial({ ...base }));
});

test("errorCodeOfStatus", () => {
  assert.equal(errorCodeOfStatus(401), "auth");
  assert.equal(errorCodeOfStatus(429), "rateLimit");
  assert.equal(errorCodeOfStatus(500), "upstream");
  assert.equal(errorCodeOfStatus(undefined), "upstream");
});
