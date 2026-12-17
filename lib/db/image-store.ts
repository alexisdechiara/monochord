/**
 * Rows of the `images` table (lib/image-cache.ts): which converted
 * pictures exist, how big they are, and when they were last served.
 * Pure database code, unit-tested on `:memory:`.
 */
import type { Sqlite } from "./open.ts";

/** Last-served times are written at most this often per picture. */
export const TOUCH_EVERY_MS = 60 * 60 * 1000;

export function recordImage(db: Sqlite, key: string, bytes: number, now = Date.now()): void {
  db.prepare(
    `INSERT INTO images (key, bytes, created_at, accessed_at) VALUES (?, ?, ?, ?)
     ON CONFLICT(key) DO UPDATE SET bytes = excluded.bytes, accessed_at = excluded.accessed_at`,
  ).run(key, bytes, now, now);
}

export function touchImage(db: Sqlite, key: string, now = Date.now()): void {
  db.prepare("UPDATE images SET accessed_at = ? WHERE key = ? AND accessed_at < ?").run(
    now,
    key,
    now - TOUCH_EVERY_MS,
  );
}

export function imageTotals(db: Sqlite): { count: number; bytes: number } {
  const row = db.prepare("SELECT COUNT(*) AS count, COALESCE(SUM(bytes), 0) AS bytes FROM images").get() as {
    count: number;
    bytes: number;
  };
  return { count: row.count, bytes: row.bytes };
}

/** Least recently served keys to drop so the total fits `budget` bytes. Rows are deleted. */
export function evictOverBudget(db: Sqlite, budget: number): string[] {
  let { bytes } = imageTotals(db);
  if (bytes <= budget) return [];
  const rows = db.prepare("SELECT key, bytes FROM images ORDER BY accessed_at ASC").iterate() as Iterable<{
    key: string;
    bytes: number;
  }>;
  const drop: string[] = [];
  for (const r of rows) {
    if (bytes <= budget) break;
    drop.push(r.key);
    bytes -= r.bytes;
  }
  const del = db.prepare("DELETE FROM images WHERE key = ?");
  db.transaction(() => drop.forEach((k) => del.run(k)))();
  return drop;
}

export function clearImages(db: Sqlite): number {
  return db.prepare("DELETE FROM images").run().changes;
}
