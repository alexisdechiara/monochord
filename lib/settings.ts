import "server-only";

import type { z } from "zod";

import { getDb } from "@/lib/db";
import { readSetting, writeSetting } from "@/lib/db/settings-store";

/**
 * Typed access to the owner's settings (theme, layout…), stored as JSON
 * in the database and validated with Zod on every read: a value that no
 * longer fits its schema (older version, hand edit) reads as the
 * default instead of breaking a page. Values are cached in memory; a
 * write updates the cache. Without a database, settings live in memory.
 */

const KEY = Symbol.for("monochord.settings");
const g = globalThis as unknown as { [KEY]?: Map<string, unknown> };
const cache = (g[KEY] ??= new Map<string, unknown>());

export function getSetting<T>(key: string, schema: z.ZodType<T>, fallback: T): T {
  let raw: unknown;
  if (cache.has(key)) raw = cache.get(key);
  else {
    try {
      const db = getDb();
      raw = db ? readSetting(db.sqlite, key) : undefined;
    } catch (err) {
      console.warn(`[settings] couldn't read ${key}:`, err);
      raw = undefined;
    }
    cache.set(key, raw);
  }
  if (raw === undefined) return fallback;
  const parsed = schema.safeParse(raw);
  return parsed.success ? parsed.data : fallback;
}

/** Save (or with `undefined`, delete) a setting. Returns false when it couldn't be stored. */
export function setSetting(key: string, value: unknown): boolean {
  try {
    const db = getDb();
    if (db) writeSetting(db.sqlite, key, value);
    cache.set(key, value);
    return !!db;
  } catch (err) {
    console.warn(`[settings] couldn't write ${key}:`, err);
    return false;
  }
}
