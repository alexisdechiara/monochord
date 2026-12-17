import "server-only";

import type { z } from "zod";

import { createJsonKv, type JsonKv } from "@/lib/json-kv";

/**
 * What the AI jobs produced, for pages to read: a `kv` store
 * (`ai-results`) keyed `<usage>:<subject>`. Pages only read it, so a
 * visit never starts an AI call; a missing or malformed entry reads as
 * null and the page shows its usual, non-AI content.
 */
const KEY = Symbol.for("monochord.ai-results");
const g = globalThis as unknown as { [KEY]?: JsonKv };
const store = () => (g[KEY] ??= createJsonKv("ai-results.json"));

/** Entries are kept about 13 months; jobs rewrite the ones still in use. */
const KEEP_SECONDS = 400 * 86_400;

export async function readAiResult<S extends z.ZodType>(key: string, schema: S): Promise<z.infer<S> | null> {
  try {
    const raw = await store().get(key);
    if (!raw) return null;
    const parsed = schema.safeParse(JSON.parse(raw));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

export async function readAiResults<S extends z.ZodType>(keys: string[], schema: S): Promise<(z.infer<S> | null)[]> {
  if (keys.length === 0) return [];
  try {
    const raws = await store().mget(keys);
    return raws.map((raw) => {
      if (!raw) return null;
      try {
        const parsed = schema.safeParse(JSON.parse(raw));
        return parsed.success ? parsed.data : null;
      } catch {
        return null;
      }
    });
  } catch {
    return keys.map(() => null);
  }
}

export async function writeAiResult(key: string, value: unknown): Promise<void> {
  await store().set(key, JSON.stringify(value), { ex: KEEP_SECONDS });
}
