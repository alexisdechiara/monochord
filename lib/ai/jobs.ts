import "server-only";

import { z } from "zod";

import { getSetting, setSetting } from "@/lib/settings";

import { AI_USAGES, isDue } from "./core";
import { getUsageSettings, isAiConfigured, pruneAiLog } from "./index";

/**
 * Background runs of the AI usages. A usage registers its job here
 * (`registerAiJob`); a timer started in `instrumentation.ts` runs each
 * enabled job when its frequency says it's due, and the owner can start
 * one from /admin/ai. Jobs call `runAi()` at most `maxCalls` times per
 * run; the budget is checked again on every call.
 */

export interface AiJobContext {
  /** The usage's "calls per run" setting. */
  maxCalls: number;
}

export interface AiJobOutcome {
  /** Calls made (cached answers included). */
  calls: number;
  /** True when the job stopped on a budget or error before finishing its work. */
  stopped?: boolean;
}

type AiJob = (ctx: AiJobContext) => Promise<AiJobOutcome>;

const KEY = Symbol.for("monochord.ai-jobs");
const g = globalThis as unknown as {
  [KEY]?: { jobs: Map<string, AiJob>; running: Set<string>; timer: ReturnType<typeof setInterval> | null };
};
const state = (g[KEY] ??= { jobs: new Map(), running: new Set(), timer: null });

const lastRunsSchema = z.record(z.string(), z.number());
const LAST_RUNS = "ai.lastRun";

export function registerAiJob(usage: string, job: AiJob): void {
  state.jobs.set(usage, job);
}

export function hasAiJob(usage: string): boolean {
  return state.jobs.has(usage);
}

export function isAiJobRunning(usage: string): boolean {
  return state.running.has(usage);
}

export function lastAiRun(usage: string): number | null {
  return getSetting(LAST_RUNS, lastRunsSchema, {})[usage] ?? null;
}

export type StartJobResult = "started" | "running" | "noJob" | "disabled" | "notConfigured";

/** Run a usage's job now (owner button, or the timer). Returns at once; the job runs in the background. */
export function startAiJob(usage: string): StartJobResult {
  const job = state.jobs.get(usage);
  if (!job) return "noJob";
  if (!isAiConfigured()) return "notConfigured";
  const settings = getUsageSettings(usage);
  if (!settings?.enabled) return "disabled";
  if (state.running.has(usage)) return "running";
  state.running.add(usage);
  setSetting(LAST_RUNS, { ...getSetting(LAST_RUNS, lastRunsSchema, {}), [usage]: Date.now() });
  void job({ maxCalls: settings.maxCallsPerRun })
    .catch((err: unknown) => console.warn(`[ai] job ${usage} failed:`, err))
    .finally(() => state.running.delete(usage));
  return "started";
}

function tick(): void {
  pruneAiLog();
  if (!isAiConfigured()) return;
  const now = Date.now();
  for (const def of AI_USAGES) {
    const settings = getUsageSettings(def.id);
    if (!settings?.enabled || !state.jobs.has(def.id)) continue;
    if (isDue(settings.frequency, lastAiRun(def.id), now)) startAiJob(def.id);
  }
}

const TICK_MS = 60 * 60 * 1000;

/** Start the hourly check (from `instrumentation.ts`). Idempotent. */
export function startAiJobs(): void {
  if (state.timer) return;
  // First check a few minutes after start, so a deploy doesn't stack it on the history sync.
  setTimeout(tick, 5 * 60 * 1000).unref?.();
  state.timer = setInterval(tick, TICK_MS);
  state.timer.unref?.();
}
