import "server-only";

import { randomUUID } from "node:crypto";
import { copyFile, mkdir, readFile, rename, unlink, writeFile } from "node:fs/promises";
import path from "node:path";

import { inBackground } from "@/lib/background-work";
import { getListensPage, getUserListenCount, ListenBrainzError } from "@/lib/clients/listenbrainz";
import { dataDir, getDb } from "@/lib/db";
import { readHistory, writeHistory, type Persisted } from "@/lib/db/history-store";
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
 * The owner's full listening history, kept in the SQLite database
 * (`listens` and `history_meta` tables, see `lib/db/history-store.ts`)
 * and held in memory. A history file from before the database
 * (`DATA_DIR/listens-<owner>.json`) is imported once: a copy goes to
 * `DATA_DIR/backups/`, then the file is renamed `.imported`. Without a
 * database (read-only volume, corrupt file) the JSON file is used as
 * before.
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
  /** What the database holds for `file` (null = JSON file storage). */
  persisted: Persisted | null;
  /** Listens the owner added (corrections), re-applied by every save for 48 h. */
  inserted?: Insert[];
}
const KEY = Symbol.for("monochord.listen-history");
const g = globalThis as unknown as { [KEY]?: HistoryRuntime };
const rt: HistoryRuntime = (g[KEY] ??= {
  file: null,
  loading: null,
  syncing: null,
  timer: null,
  persisted: null,
});

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function intervalMinutes(): number {
  return parseSyncInterval(process.env.HISTORY_SYNC_INTERVAL_MINUTES);
}

function historyPath(owner: string): string {
  // Encoded: the name now comes from ListenBrainz via the setup wizard,
  // so it must never be able to point outside DATA_DIR.
  return path.join(dataDir(), `listens-${encodeURIComponent(owner.toLowerCase())}.json`);
}

/** The pre-database JSON file, or null when there is none. */
async function readLegacyFile(owner: string): Promise<HistoryFile | null> {
  try {
    return parseHistoryFile(await readFile(historyPath(owner), "utf8"), owner);
  } catch {
    return null;
  }
}

/** Move the JSON history into the database, keeping a backup copy. */
async function importLegacyFile(owner: string, file: HistoryFile): Promise<Persisted> {
  const db = getDb();
  if (!db) throw new Error("no database");
  const source = historyPath(owner);
  const backups = path.join(dataDir(), "backups");
  await mkdir(backups, { recursive: true });
  await copyFile(source, path.join(backups, `${path.basename(source)}.pre-sqlite`));
  const persisted = writeHistory(db.sqlite, file, new Map());
  await rename(source, `${source}.imported`).catch(() => {});
  console.info(`[listen-history] imported ${file.listens.length} listens into the database`);
  return persisted;
}

async function loadFromStorage(owner: string): Promise<HistoryFile> {
  const db = getDb();
  if (db) {
    try {
      const stored = readHistory(db.sqlite, owner);
      if (stored) {
        rt.persisted = stored.persisted;
        return stored.file;
      }
      const legacy = await readLegacyFile(owner);
      // An unreadable file or one of another owner parses as empty: leave
      // it where it is rather than import nothing and rename it.
      if (legacy && (legacy.listens.length > 0 || legacy.complete)) {
        rt.persisted = await importLegacyFile(owner, legacy);
        return legacy;
      }
      rt.persisted = new Map();
      return emptyHistory(owner);
    } catch (err) {
      console.warn("[listen-history] database unavailable, using the JSON file:", err);
    }
  }
  rt.persisted = null;
  return (await readLegacyFile(owner)) ?? emptyHistory(owner);
}

async function load(): Promise<HistoryFile> {
  const owner = ownerUsername();
  if (rt.file && rt.file.user.toLowerCase() === owner.toLowerCase()) return rt.file;
  rt.loading ??= (async () => {
    try {
      rt.file = await loadFromStorage(owner);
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
  const db = getDb();
  if (db && rt.persisted) {
    try {
      rt.persisted = writeHistory(db.sqlite, file, rt.persisted);
      return;
    } catch (err) {
      // The transaction rolled back: what is on disk is unchanged, and
      // the next save writes the difference again.
      console.warn("[listen-history] couldn't write the history:", err);
      return;
    }
  }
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

/**
 * One page, tried again with a growing pause while ListenBrainz is the
 * problem (no connection, no answer in time, rate limit, 5xx, a web
 * page instead of data). A request it refuses (4xx) won't do better the
 * next time: the sync stops. During an outage the client pauses its own
 * calls (`lib/upstream-gate.ts`), so these tries cost ListenBrainz
 * next to nothing.
 */
async function fetchPage(owner: string, maxTs?: number): Promise<StoredListen[]> {
  for (let attempt = 1; ; attempt++) {
    try {
      const page = await getListensPage(owner, { maxTs });
      return page.map(toStoredListen);
    } catch (err) {
      const failure = err instanceof ListenBrainzError ? err.failure : undefined;
      const retryable = failure !== undefined && failure.kind !== "rejected";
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
  // In the background lane: a page being rendered for a visitor always
  // goes before the sync at ListenBrainz's door, even when the sync was
  // started by that page.
  rt.syncing ??= inBackground(async () => {
    try {
      let file = await load();
      file = await topUp(file);
      if (recountDue(file, Date.now())) {
        file = afterRecount(file, await getUserListenCount(file.user, { fresh: true }), Date.now());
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
  });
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

/** Undo `removeFromHistory` for a deletion that was never sent. */
export async function restoreInHistory(
  target: { ts: number; msid: string },
  listen: StoredListen | null,
): Promise<void> {
  try {
    const file = await load();
    const deleted = (file.deleted ?? []).filter((d) => !(d.ts === target.ts && d.msid === target.msid));
    // `save` merges the marks of the file in memory: take this one out of both.
    rt.file = { ...file, deleted };
    await save({ ...rt.file, listens: listen ? mergeListens(file.listens, [listen]) : file.listens });
  } catch (err) {
    console.warn("[listen-history] couldn't restore a listen:", err);
  }
}

/** The first listen the history has that matches, or null. */
export async function findInHistory(matches: (l: StoredListen) => boolean): Promise<StoredListen | null> {
  const file = await load().catch(() => null);
  return file?.listens.find(matches) ?? null;
}

/**
 * Listens straight from ListenBrainz, minus those the owner deleted: it
 * runs deletions in batches, and one made during an outage is still
 * waiting to be sent.
 */
export async function withoutDeletedListens<T extends { listened_at: number; recording_msid?: string }>(
  listens: T[],
): Promise<T[]> {
  const deleted = (await load().catch(() => null))?.deleted ?? [];
  if (deleted.length === 0) return listens;
  const gone = new Set(deleted.map((d) => `${d.ts}|${d.msid}`));
  return listens.filter((l) => !gone.has(`${l.listened_at}|${l.recording_msid}`));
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

/**
 * Walk the whole history again from now (admin "full sync"): catches
 * listens imported later with old dates without waiting for the weekly
 * count check. Runs in the background; returns at once.
 */
export async function requestFullResync(): Promise<void> {
  try {
    const file = await load();
    await save({ ...file, rewalkFrom: Math.floor(Date.now() / 1000) + 1 });
    void syncHistory();
  } catch (err) {
    console.warn("[listen-history] couldn't start a full sync:", err);
  }
}

/** Whether a sync is running right now (admin data page). */
export function isHistorySyncing(): boolean {
  return rt.syncing !== null;
}
