/**
 * Runs once when the Next.js server starts. Opens the database, starts
 * its daily backup, the background sync of the owner's full listening
 * history (`lib/listen-history.ts`) and the warm-up of artist photos
 * (`lib/cache-warmup.ts`).
 * Skipped during `next build` and on the edge runtime.
 */
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  if (process.env.NEXT_PHASE === "phase-production-build") return;
  // Load the setup wizard's settings (DATA_DIR/instance.json) into
  // process.env before anything reads them.
  const { ensureInstanceEnv } = await import("./lib/instance-config");
  ensureInstanceEnv();
  // Open the SQLite database (migrations run here) before the sync
  // reads it, then start the daily backup.
  const { getDb } = await import("./lib/db");
  getDb();
  const { startDailyBackup } = await import("./lib/db/backup");
  startDailyBackup();
  const { startHistorySync } = await import("./lib/listen-history");
  startHistorySync();
  const { startCacheWarmup } = await import("./lib/cache-warmup");
  startCacheWarmup();
  // Optional AI usages (lib/ai/): nothing runs without a key and an enabled usage.
  const { registerAiUsages } = await import("./lib/ai/usages");
  registerAiUsages();
  const { startAiJobs } = await import("./lib/ai/jobs");
  startAiJobs();
}
