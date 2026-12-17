import "server-only";

import { randomUUID } from "node:crypto";
import { mkdir, readFile, rename, unlink, writeFile } from "node:fs/promises";
import path from "node:path";

import { getListensPage, getUserListenCount, ListenBrainzError } from "@/lib/clients/listenbrainz";
import { dataDir } from "@/lib/json-kv";
import { unifyIdentities } from "@/lib/listen-identity";
import { dedupeListens } from "@/lib/listen-dedupe";
import { ownerUsername } from "@/lib/owner-name";
import {
  afterRecount,
  applyBackfillPage,
  backfillCursor,
  emptyHistory,
  isStale,
  mergeListens,
  mergeTombstones,
  parseHistoryFile,
  parseSyncInterval,
  recountDue,
  removeListen,
  toStoredListen,
  topUpReachedCache,
  withInserted,
  withoutDeleted,
  TOMBSTONE_TTL_MS,
  type HistoryFile,
  type Insert,
  type StoredListen,
} from "@/lib/listen-history-core";

/**
 * The owner's full listening history, cached as one JSON file on the
 * data volume (`DATA_DIR/listens-<owner>.json`) and held in memory.
 *
 * - First run: walks the whole history backwards, 1,000 listens per
 *   ListenBrainz call, one call per second, saving as it goes. A
 *   restart resumes where it stopped.
 * - Once a week, compares its count with ListenBrainz's; when
 *   ListenBrainz has more (listens imported later with old dates), it
 *   walks the whole history again, merging.
 * - Afterwards: tops up the newest listens every
 *   `HISTORY_SYNC_INTERVAL_MINUTES` (timer started from
 *   `instrumentation.ts`) and right after an owner action.
 *
 * Reads never wait for ListenBrainz: `getListenHistory()` returns what
 * is on disk plus a status, and kicks a sync in the background when the
 * data is stale. Every failure is logged and swallowed.
 *
 * Known limit: listens sharing the exact second of a page boundary can
 * be skipped by the `max_ts` walk (ListenBrainz's cursor is a timestamp).
 */

export type HistoryState = "empty" | "building" | "ready";

export interface HistoryStatus {
  state: HistoryState;
  count: number;
  complete: boolean;
  /** Last successful fetch of the newest listens (unix ms), or null. */
  syncedAt: number | null;
}

const PAGE_DELAY_MS = 1_000;
const SAVE_EVERY_PAGES = 10;
const MAX_TOP_UP_PAGES = 50;
const MAX_ATTEMPTS = 4;

// Module state lives on globalThis: the instrumentation hook and the
// route bundles can load separate copies of this module.
interface HistoryRuntime {
  file: HistoryFile | null;
  loading: Promise<HistoryFile> | null;
  syncing: Promise<void> | null;
  timer: ReturnType<typeof setInterval> | null;
  /** Listens the owner added (corrections), re-applied by every save for 48 h. */
  inserted?: Insert[];
}
const KEY = Symbol.for("monochord.listen-history");
const g = globalThis as unknown as { [KEY]?: HistoryRuntime };
const rt: HistoryRuntime = (g[KEY] ??= { file: null, loading: null, syncing: null, timer: null });

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function intervalMinutes(): number {
  return parseSyncInterval(process.env.HISTORY_SYNC_INTERVAL_MINUTES);
}

function historyPath(owner: string): string {
  // Encoded: the name now comes from ListenBrainz via the setup wizard,
  // so it must never be able to point outside DATA_DIR.
  return path.join(dataDir(), `listens-${encodeURIComponent(owner.toLowerCase())}.json`);
}

async function load(): Promise<HistoryFile> {
  const owner = ownerUsername();
  if (rt.file && rt.file.user.toLowerCase() === owner.toLowerCase()) return rt.file;
  rt.loading ??= (async () => {
    try {
      rt.file = parseHistoryFile(await readFile(historyPath(owner), "utf8"), owner);
    } catch {
      rt.file = emptyHistory(owner);
    }
    rt.loading = null;
    return rt.file;
  })();
  return rt.loading;
}

async function save(input: HistoryFile): Promise<void> {
  // A sync works on its own copy of the file for minutes; a deletion made
  // meanwhile lives in rt.file. Merging the tombstones of both, and
  // filtering with them, means no save can bring a deleted listen back.
  // Same for a correction: its new copy is re-added from rt.inserted.
  const now = Date.now();
  const deleted = mergeTombstones(input.deleted, rt.file?.deleted, now);
  rt.inserted = (rt.inserted ?? []).filter((i) => now - i.at < TOMBSTONE_TTL_MS);
  const listens = withInserted(input.listens, rt.inserted, now);
  const file: HistoryFile = { ...input, deleted, listens: withoutDeleted(listens, deleted) };
  rt.file = file;
  const target = historyPath(file.user);
  // One temp file per write: two overlapping saves must never
  // interleave in the same file before the atomic rename.
  const tmp = `${target}.${process.pid}.${randomUUID()}.tmp`;
  try {
    await mkdir(path.dirname(target), { recursive: true });
    await writeFile(tmp, JSON.stringify(file));
    await rename(tmp, target);
  } catch (err) {
    console.warn("[listen-history] couldn't write the history file:", err);
    await unlink(tmp).catch(() => {});
  }
}

/** One page, retried with a growing pause on rate limits and outages. */
async function fetchPage(owner: string, maxTs?: number): Promise<StoredListen[]> {
  for (let attempt = 1; ; attempt++) {
    try {
      const page = await getListensPage(owner, { maxTs });
      return page.map(toStoredListen);
    } catch (err) {
      const retryable =
        err instanceof ListenBrainzError && [429, 502, 503, 504].includes(err.status);
      if (!retryable || attempt >= MAX_ATTEMPTS) throw err;
      await sleep(10_000 * attempt);
    }
  }
}

async function topUp(file: HistoryFile): Promise<HistoryFile> {
  const newest = file.listens[0]?.ts ?? null;
  const fetched: StoredListen[] = [];
  let maxTs: number | undefined;
  for (let i = 0; i < MAX_TOP_UP_PAGES; i++) {
    const page = await fetchPage(file.user, maxTs);
    fetched.push(...page);
    if (topUpReachedCache(page, newest)) break;
    maxTs = page[page.length - 1].ts;
    await sleep(PAGE_DELAY_MS);
  }
  const next = { ...file, listens: mergeListens(file.listens, fetched), syncedAt: Date.now() };
  await save(next);
  return next;
}

async function backfill(start: HistoryFile): Promise<HistoryFile> {
  let file = start;
  let pages = 0;
  for (let cursor = backfillCursor(file); cursor !== null; cursor = backfillCursor(file)) {
    await sleep(PAGE_DELAY_MS);
    const page = await fetchPage(file.user, cursor);
    file = applyBackfillPage(file, page);
    if (page.length === 0 || ++pages % SAVE_EVERY_PAGES === 0) await save(file);
  }
  return file;
}

/** Fetch what's new, then keep filling in the past. Single-flight. */
export function syncHistory(): Promise<void> {
  // Nothing to sync before the setup wizard has named an owner.
  if (!ownerUsername()) return Promise.resolve();
  rt.syncing ??= (async () => {
    try {
      let file = await load();
      file = await topUp(file);
      if (recountDue(file, Date.now())) {
        file = afterRecount(file, await getUserListenCount(file.user), Date.now());
        await save(file);
      }
      if (backfillCursor(file) !== null) await backfill(file);
    } catch (err) {
      // Partial progress is kept in memory and saved on the next run.
      console.warn(
        "[listen-history] sync stopped:",
        err instanceof Error ? err.message : err,
      );
    } finally {
      rt.syncing = null;
    }
  })();
  return rt.syncing;
}

// The file keeps every listen ListenBrainz has; readers get duplicate
// submissions of the same play filtered out (memoized per file version).
let visibleFor: StoredListen[] | null = null;
let visible: StoredListen[] = [];
function visibleListens(file: HistoryFile): StoredListen[] {
  if (visibleFor !== file.listens) {
    // One identity per artist / album / track (MBID-less copies joined
    // to the MBID their name carries elsewhere), see lib/listen-identity.
    visible = unifyIdentities(dedupeListens(file.listens, (l) => l));
    visibleFor = file.listens;
  }
  return visible;
}

function statusOf(file: HistoryFile): HistoryStatus {
  const state: HistoryState =
    file.listens.length === 0 && !file.complete
      ? rt.syncing
        ? "building"
        : "empty"
      : file.complete
        ? "ready"
        : "building";
  return {
    state,
    count: file.listens.length,
    complete: file.complete,
    syncedAt: file.syncedAt,
  };
}

/**
 * The cached history (newest first) and its status. Never waits for
 * ListenBrainz; starts a background sync when the data is stale.
 */
export async function getListenHistory(): Promise<{
  listens: StoredListen[];
  status: HistoryStatus;
}> {
  const file = await load().catch(() => emptyHistory(ownerUsername()));
  const maxAge = Math.max(intervalMinutes(), 1) * 60_000;
  if (!rt.syncing && (isStale(file.syncedAt, Date.now(), maxAge) || !file.complete)) {
    void syncHistory();
  }
  return { listens: visibleListens(file), status: statusOf(file) };
}

/** Drop a listen the owner just deleted on ListenBrainz. */
export async function removeFromHistory(target: { ts: number; msid: string }): Promise<void> {
  try {
    const file = await load();
    await save({
      ...file,
      listens: removeListen(file.listens, target),
      deleted: [...(file.deleted ?? []), { ...target, at: Date.now() }],
    });
  } catch (err) {
    console.warn("[listen-history] couldn't remove a listen:", err);
  }
}

/**
 * Swap a corrected listen in: the old one is dropped (with a tombstone,
 * like a delete) and the new one merged at its place. A top-up only
 * reads the newest listens, so an edit of an older listen must be
 * written here or it would be missing until the weekly recount.
 */
export async function replaceInHistory(
  old: { ts: number; msid: string },
  fresh: StoredListen,
): Promise<void> {
  try {
    const file = await load();
    rt.inserted = [...(rt.inserted ?? []), { listen: fresh, at: Date.now() }];
    await save({
      ...file,
      listens: mergeListens(removeListen(file.listens, old), [fresh]),
      deleted: [...(file.deleted ?? []), { ...old, at: Date.now() }],
    });
  } catch (err) {
    console.warn("[listen-history] couldn't replace a listen:", err);
  }
}

/** After an owner action: fetch the newest listens without waiting. */
export function requestHistoryRefresh(): void {
  void syncHistory();
}

/** Start the periodic sync (from `instrumentation.ts`). Idempotent. */
export function startHistorySync(): void {
  const minutes = intervalMinutes();
  if (rt.timer || minutes === 0) return;
  void syncHistory();
  rt.timer = setInterval(() => void syncHistory(), minutes * 60_000);
  rt.timer.unref?.();
}
