import "server-only";

import { createHash } from "node:crypto";
import { mkdir, readFile, rm, writeFile, readdir } from "node:fs/promises";
import path from "node:path";

import { dataDir, getDb } from "@/lib/db";
import { clearImages, evictOverBudget, imageTotals, recordImage, touchImage } from "@/lib/db/image-store";
import { encodeImage, type EncodedFormat } from "@/lib/image-encode";
import { fetchImageSource } from "@/lib/image-fetch";
import { type ImageWidth } from "@/lib/image-proxy";

/**
 * Covers and artist photos converted once to AVIF + WebP and kept in
 * DATA_DIR/images, within IMAGE_CACHE_MB (default 1000 MB, least
 * recently served dropped first). A picture not converted yet is
 * queued (one conversion at a time) and its original served meanwhile,
 * so a cold page is never slower than without the cache.
 */

const MAX_QUEUE = 200;
/** A source that failed isn't fetched again before this. */
const FAILURE_TTL_MS = 60 * 60 * 1000;

export const imagesDir = () => path.join(dataDir(), "images");
const fileFor = (key: string, format: EncodedFormat) => path.join(imagesDir(), `${key}.${format}`);

export function imageKey(url: string, width: ImageWidth): string {
  return `${createHash("sha256").update(url).digest("hex").slice(0, 32)}-${width}`;
}

function budgetBytes(): number {
  const mb = Number(process.env.IMAGE_CACHE_MB);
  // Decimal megabytes, like the sizes the admin page shows.
  return (Number.isFinite(mb) && mb > 0 ? mb : 1000) * 1_000_000;
}

type State = {
  queue: { key: string; url: string; width: ImageWidth }[];
  queued: Set<string>;
  failed: Map<string, number>;
  running: boolean;
};
const g = globalThis as unknown as { __monochordImageCache?: State };
const state: State = (g.__monochordImageCache ??= { queue: [], queued: new Set(), failed: new Map(), running: false });

/** The stored picture in the format asked for (WebP if the AVIF is missing), or null. */
export async function readCachedImage(
  key: string,
  format: EncodedFormat,
): Promise<{ body: Buffer; format: EncodedFormat } | null> {
  const order: EncodedFormat[] = format === "avif" ? ["avif", "webp"] : ["webp"];
  for (const f of order) {
    try {
      const body = await readFile(fileFor(key, f));
      try {
        const db = getDb();
        if (db) touchImage(db.sqlite, key);
      } catch {
        // Bookkeeping only.
      }
      return { body, format: f };
    } catch {
      // Try the next format.
    }
  }
  return null;
}

/** Queue a conversion; returns false when it can't be (queue full, recent failure). */
export function queueImage(url: string, width: ImageWidth): boolean {
  const key = imageKey(url, width);
  if (state.queued.has(key)) return true;
  const failedAt = state.failed.get(key);
  if (failedAt && Date.now() - failedAt < FAILURE_TTL_MS) return false;
  if (state.queue.length >= MAX_QUEUE) return false;
  state.queued.add(key);
  state.queue.push({ key, url, width });
  void drain();
  return true;
}

async function drain(): Promise<void> {
  if (state.running) return;
  state.running = true;
  try {
    while (state.queue.length) {
      const job = state.queue.shift()!;
      try {
        await convert(job.key, job.url, job.width);
        state.failed.delete(job.key);
      } catch {
        state.failed.set(job.key, Date.now());
        if (state.failed.size > 2000) state.failed.clear();
      } finally {
        state.queued.delete(job.key);
      }
    }
  } finally {
    state.running = false;
  }
}

async function convert(key: string, url: string, width: ImageWidth): Promise<void> {
  const source = await fetchImageSource(url);
  const avif = await encodeImage(source, "avif", width);
  const webp = await encodeImage(source, "webp", width);
  await mkdir(imagesDir(), { recursive: true });
  await Promise.all([writeFile(fileFor(key, "avif"), avif), writeFile(fileFor(key, "webp"), webp)]);
  const db = getDb();
  if (!db) return;
  recordImage(db.sqlite, key, avif.byteLength + webp.byteLength);
  for (const old of evictOverBudget(db.sqlite, budgetBytes())) await removeFiles(old);
}

async function removeFiles(key: string): Promise<void> {
  await Promise.all((["avif", "webp"] as const).map((f) => rm(fileFor(key, f), { force: true })));
}

export function imageCacheStats(): { count: number; bytes: number; budget: number } {
  try {
    const db = getDb();
    const totals = db ? imageTotals(db.sqlite) : { count: 0, bytes: 0 };
    return { ...totals, budget: budgetBytes() };
  } catch {
    return { count: 0, bytes: 0, budget: budgetBytes() };
  }
}

/** Deletes every converted picture; they're made again as pages are viewed. */
export async function clearImageCache(): Promise<number> {
  const db = getDb();
  const count = db ? clearImages(db.sqlite) : 0;
  const files = await readdir(imagesDir()).catch(() => [] as string[]);
  await Promise.all(files.map((f) => rm(path.join(imagesDir(), f), { force: true })));
  state.failed.clear();
  return count;
}
