import "server-only";

import { mkdirSync } from "node:fs";
import path from "node:path";
import { drizzle, type BetterSQLite3Database } from "drizzle-orm/better-sqlite3";

import { migrate, openDatabase, type Sqlite } from "./open";
import * as schema from "./schema";

/**
 * Monochord's SQLite database, `DATA_DIR/monochord.db` (`/data` in the
 * Docker image). One process writes it: Monochord runs as a single
 * container, so no server or connection pool is needed.
 *
 * `getDb()` opens it once (migrations included) and returns null when
 * that fails (read-only volume, corrupt file): callers fall back to
 * memory, a broken database must never take a page down.
 */

export function dataDir(): string {
  return process.env.DATA_DIR || path.join(process.cwd(), ".data");
}

export function databasePath(): string {
  return path.join(dataDir(), "monochord.db");
}

export interface Db {
  sqlite: Sqlite;
  orm: BetterSQLite3Database<typeof schema>;
}

// On globalThis: the instrumentation hook and the route bundles can load
// separate copies of this module, and they must share one connection.
const KEY = Symbol.for("monochord.db");
const g = globalThis as unknown as { [KEY]?: { db: Db | null; tried: boolean } };
const state = (g[KEY] ??= { db: null, tried: false });

export function getDb(): Db | null {
  if (state.tried) return state.db;
  state.tried = true;
  try {
    mkdirSync(dataDir(), { recursive: true });
    const sqlite = openDatabase(databasePath());
    const ran = migrate(sqlite);
    if (ran > 0) console.info(`[db] applied ${ran} migration(s)`);
    state.db = { sqlite, orm: drizzle(sqlite, { schema }) };
  } catch (err) {
    console.error("[db] couldn't open the database, using memory only:", err);
    state.db = null;
  }
  return state.db;
}

export { schema };
