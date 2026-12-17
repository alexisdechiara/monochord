/**
 * Log of optional AI calls (`ai_usage` table): what each call cost, for
 * the monthly budget and the admin's counter. Pure database code (no
 * `server-only`), unit-tested on an in-memory database.
 */
import type { Sqlite } from "./open.ts";

export interface AiUsageRow {
  ts: number;
  usage: string;
  provider: string;
  model: string;
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  costMicroUsd: number;
  ok: boolean;
  error?: string | null;
  cached?: boolean;
}

export interface AiTotals {
  calls: number;
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  costMicroUsd: number;
}

export const EMPTY_TOTALS: AiTotals = {
  calls: 0,
  inputTokens: 0,
  outputTokens: 0,
  cacheReadTokens: 0,
  costMicroUsd: 0,
};

/** Rows older than this are pruned (13 months, so a year-on-year view stays possible). */
export const AI_USAGE_KEEP_MS = 13 * 31 * 24 * 3600 * 1000;

export function logAiUsage(db: Sqlite, row: AiUsageRow): void {
  db.prepare(
    `INSERT INTO ai_usage (ts, usage, provider, model, input_tokens, output_tokens,
       cache_read_tokens, cost_micro_usd, ok, error, cached)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    row.ts,
    row.usage,
    row.provider,
    row.model,
    Math.max(0, Math.round(row.inputTokens)),
    Math.max(0, Math.round(row.outputTokens)),
    Math.max(0, Math.round(row.cacheReadTokens)),
    Math.max(0, Math.round(row.costMicroUsd)),
    row.ok ? 1 : 0,
    row.error ?? null,
    row.cached ? 1 : 0,
  );
}

const SUMS = `COUNT(*) AS calls,
  COALESCE(SUM(input_tokens), 0) AS inputTokens,
  COALESCE(SUM(output_tokens), 0) AS outputTokens,
  COALESCE(SUM(cache_read_tokens), 0) AS cacheReadTokens,
  COALESCE(SUM(cost_micro_usd), 0) AS costMicroUsd`;

/** Totals since `since` (unix ms), optionally for one usage. Cached answers are not counted as calls. */
export function aiTotalsSince(db: Sqlite, since: number, usage?: string): AiTotals {
  const row = usage
    ? db
        .prepare<[number, string], AiTotals>(
          `SELECT ${SUMS} FROM ai_usage WHERE ts >= ? AND usage = ? AND cached = 0`,
        )
        .get(since, usage)
    : db
        .prepare<[number], AiTotals>(`SELECT ${SUMS} FROM ai_usage WHERE ts >= ? AND cached = 0`)
        .get(since);
  return row ?? { ...EMPTY_TOTALS };
}

/** Totals per usage since `since`. */
export function aiTotalsByUsage(db: Sqlite, since: number): (AiTotals & { usage: string })[] {
  return db
    .prepare<[number], AiTotals & { usage: string }>(
      `SELECT usage, ${SUMS} FROM ai_usage WHERE ts >= ? AND cached = 0 GROUP BY usage ORDER BY costMicroUsd DESC`,
    )
    .all(since);
}

/** Answers served from the response cache since `since`. */
export function aiCachedHitsSince(db: Sqlite, since: number): number {
  return (
    db
      .prepare<[number], { n: number }>("SELECT COUNT(*) AS n FROM ai_usage WHERE ts >= ? AND cached = 1")
      .get(since)?.n ?? 0
  );
}

/** Last call (any outcome) of a usage, unix ms. */
export function aiLastCall(db: Sqlite, usage: string): { ts: number; ok: boolean; error: string | null } | null {
  const row = db
    .prepare<[string], { ts: number; ok: number; error: string | null }>(
      "SELECT ts, ok, error FROM ai_usage WHERE usage = ? AND cached = 0 ORDER BY ts DESC LIMIT 1",
    )
    .get(usage);
  return row ? { ts: row.ts, ok: row.ok === 1, error: row.error } : null;
}

export function pruneAiUsage(db: Sqlite, now = Date.now()): number {
  return db.prepare("DELETE FROM ai_usage WHERE ts < ?").run(now - AI_USAGE_KEEP_MS).changes;
}
