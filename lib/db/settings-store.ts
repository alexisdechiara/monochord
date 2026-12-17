/**
 * Owner-editable settings (`settings` table): one JSON value per key.
 * Pure database code, unit-tested on an in-memory database.
 */
import type { Sqlite } from "./open.ts";

export function readSetting(db: Sqlite, key: string): unknown {
  const row = db
    .prepare<[string], { value: string }>("SELECT value FROM settings WHERE key = ?")
    .get(key);
  if (!row) return undefined;
  try {
    return JSON.parse(row.value);
  } catch {
    return undefined;
  }
}

export function writeSetting(db: Sqlite, key: string, value: unknown, now = Date.now()): void {
  if (value === undefined) {
    db.prepare("DELETE FROM settings WHERE key = ?").run(key);
    return;
  }
  db.prepare(
    `INSERT INTO settings (key, value, updated_at) VALUES (?, ?, ?)
     ON CONFLICT (key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
  ).run(key, JSON.stringify(value), now);
}
