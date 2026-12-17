import "server-only";

import { mkdir, readdir, unlink } from "node:fs/promises";
import path from "node:path";

import { dataDir, getDb } from "./index";
import { backupFileName, backupsToDrop, isBackupDue } from "./backup-core";

/**
 * Daily copy of the database to `DATA_DIR/backups/`, the 7 newest kept.
 * Uses SQLite's online backup, so it is consistent even while the
 * history sync writes. Started from `instrumentation.ts`; failures are
 * logged, never thrown.
 */

const KEEP = 7;
const CHECK_EVERY_MS = 60 * 60_000;

export function backupsDir(): string {
  return path.join(dataDir(), "backups");
}

export async function listBackups(): Promise<string[]> {
  try {
    return (await readdir(backupsDir())).filter((f) => /^monochord-\d{4}-\d{2}-\d{2}\.db$/.test(f)).sort();
  } catch {
    return [];
  }
}

/** Back up now (or only when today's backup is missing). Returns the file name. */
export async function backupDatabase(opts: { onlyIfDue?: boolean } = {}): Promise<string | null> {
  const db = getDb();
  if (!db) return null;
  try {
    const existing = await listBackups();
    const name = backupFileName(new Date());
    if (opts.onlyIfDue && !isBackupDue(existing, name)) return null;
    await mkdir(backupsDir(), { recursive: true });
    await db.sqlite.backup(path.join(backupsDir(), name));
    for (const old of backupsToDrop([...new Set([...existing, name])], KEEP)) {
      await unlink(path.join(backupsDir(), old)).catch(() => {});
    }
    return name;
  } catch (err) {
    console.warn("[db] backup failed:", err);
    return null;
  }
}

const KEY = Symbol.for("monochord.db-backup");
const g = globalThis as unknown as { [KEY]?: ReturnType<typeof setInterval> };

export function startDailyBackup(): void {
  if (g[KEY]) return;
  void backupDatabase({ onlyIfDue: true });
  g[KEY] = setInterval(() => void backupDatabase({ onlyIfDue: true }), CHECK_EVERY_MS);
  g[KEY].unref?.();
}
