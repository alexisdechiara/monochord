/**
 * Opening and migrating the database, without `server-only` so unit
 * tests can run it on an in-memory database.
 */
import Database from "better-sqlite3";
import { MIGRATIONS } from "./migrations.ts";

export type Sqlite = Database.Database;

/** Apply the migrations the database hasn't seen yet, each in a transaction. */
export function migrate(db: Sqlite, migrations: readonly string[] = MIGRATIONS): number {
  const current = db.pragma("user_version", { simple: true }) as number;
  for (let i = current; i < migrations.length; i++) {
    db.transaction(() => {
      db.exec(migrations[i]);
      db.pragma(`user_version = ${i + 1}`);
    })();
  }
  return migrations.length - current;
}

/** Open (or create) a database file with the settings Monochord relies on. */
export function openDatabase(file: string): Sqlite {
  const db = new Database(file);
  // WAL: readers never wait for the writer (the history sync).
  db.pragma("journal_mode = WAL");
  db.pragma("synchronous = NORMAL");
  db.pragma("busy_timeout = 5000");
  db.pragma("foreign_keys = ON");
  return db;
}
