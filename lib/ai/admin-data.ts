import "server-only";

import { getDb } from "@/lib/db";
import {
  EMPTY_TOTALS,
  aiCachedHitsSince,
  aiLastCall,
  aiTotalsByUsage,
  aiTotalsSince,
  type AiTotals,
} from "@/lib/db/ai-usage-store";
import { displayTimeZone } from "@/lib/display-timezone";
import { isSetByEnv } from "@/lib/instance-config";

import { AI_USAGES, DEFAULT_MODELS, monthStartMs, type AiErrorCode, type AiSettings, type AiUsageSettings } from "./core";
import { getAiSettings, getUsageSettings, hasAiKey, providerProblem } from "./index";
import { hasAiJob, isAiJobRunning, lastAiRun } from "./jobs";

/** Everything /admin/ai shows. Plain data (crosses into the client form). Never throws. */
export interface AiAdminData {
  settings: AiSettings;
  providerDefaultModel: string | null;
  hasKey: boolean;
  keyFromEnv: boolean;
  problem: AiErrorCode | null;
  database: boolean;
  month: AiTotals & { since: number; cachedHits: number };
  /** Calls of the key test. */
  test: AiTotals;
  usages: {
    id: string;
    planned: boolean;
    settings: AiUsageSettings;
    hasJob: boolean;
    running: boolean;
    lastRun: number | null;
    lastCall: { ts: number; ok: boolean; error: string | null } | null;
    month: AiTotals;
  }[];
}

export function aiAdminData(now = Date.now()): AiAdminData {
  const settings = getAiSettings();
  const db = getDb();
  const since = monthStartMs(now, displayTimeZone());
  let month: AiAdminData["month"] = { ...EMPTY_TOTALS, since, cachedHits: 0 };
  let byUsage = new Map<string, AiTotals>();
  try {
    if (db) {
      month = { ...aiTotalsSince(db.sqlite, since), since, cachedHits: aiCachedHitsSince(db.sqlite, since) };
      byUsage = new Map(aiTotalsByUsage(db.sqlite, since).map(({ usage, ...t }) => [usage, t]));
    }
  } catch (err) {
    console.warn("[ai] couldn't read the usage log:", err);
  }
  return {
    settings,
    providerDefaultModel: DEFAULT_MODELS[settings.provider],
    hasKey: hasAiKey(),
    keyFromEnv: isSetByEnv("AI_API_KEY"),
    problem: providerProblem(settings),
    database: !!db,
    month,
    test: byUsage.get("test") ?? { ...EMPTY_TOTALS },
    usages: AI_USAGES.map((def) => {
      let lastCall: AiAdminData["usages"][number]["lastCall"] = null;
      try {
        lastCall = db ? aiLastCall(db.sqlite, def.id) : null;
      } catch {
        lastCall = null;
      }
      return {
        id: def.id,
        planned: !!def.planned,
        settings: getUsageSettings(def.id)!,
        hasJob: hasAiJob(def.id),
        running: isAiJobRunning(def.id),
        lastRun: lastAiRun(def.id),
        lastCall,
        month: byUsage.get(def.id) ?? { ...EMPTY_TOTALS },
      };
    }),
  };
}
