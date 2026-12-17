import "server-only";

import { stat } from "node:fs/promises";
import path from "node:path";

import { databasePath, getDb } from "@/lib/db";
import { backupsDir, listBackups } from "@/lib/db/backup";
import { kvStoreCounts } from "@/lib/db/kv-store";
import { getListenHistory, isHistorySyncing, type HistoryStatus } from "@/lib/listen-history";

/** Everything the admin's data page shows. Never throws. */
export interface AdminData {
  database: { ok: boolean; bytes: number };
  history: HistoryStatus & { syncing: boolean; oldestTs: number | null; newestTs: number | null };
  caches: { store: string; count: number }[];
  backups: { name: string; bytes: number }[];
}

async function size(file: string): Promise<number> {
  try {
    return (await stat(file)).size;
  } catch {
    return 0;
  }
}

export async function adminData(): Promise<AdminData> {
  const db = getDb();
  const dbFile = databasePath();
  const bytes = (await size(dbFile)) + (await size(`${dbFile}-wal`));
  let caches: AdminData["caches"] = [];
  try {
    caches = db ? kvStoreCounts(db.sqlite) : [];
  } catch {
    caches = [];
  }
  const { listens, status } = await getListenHistory().catch(() => ({
    listens: [],
    status: { state: "empty", count: 0, complete: false, syncedAt: null } satisfies HistoryStatus,
  }));
  const names = (await listBackups()).reverse();
  const backups = await Promise.all(
    names.map(async (name) => ({ name, bytes: await size(path.join(backupsDir(), name)) })),
  );
  return {
    database: { ok: !!db, bytes },
    history: {
      ...status,
      syncing: isHistorySyncing(),
      newestTs: listens[0]?.ts ?? null,
      oldestTs: listens.at(-1)?.ts ?? null,
    },
    caches,
    backups,
  };
}
