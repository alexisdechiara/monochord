/**
 * The owner's listening history in SQLite (`listens` + `history_meta`).
 * Pure database code, unit-tested on an in-memory database; the sync
 * logic lives in `lib/listen-history.ts`.
 *
 * Writes are incremental: the caller keeps what is on disk (key → the
 * listen object last written), and a save only writes the listens that
 * are new or were replaced (a re-fetch with a fresher MBID mapping makes
 * a new object) and deletes the gone ones, instead of rewriting the
 * whole history like the JSON file did.
 */
import {
  HISTORY_VERSION,
  listenKey,
  type HistoryFile,
  type StoredListen,
  type Tombstone,
} from "../listen-history-core.ts";
import type { Sqlite } from "./open.ts";

interface ListenRow {
  key: string;
  ts: number;
  msid: string | null;
  track: string;
  artist: string;
  release: string | null;
  recording_mbid: string | null;
  release_mbid: string | null;
  release_group_mbid: string | null;
  artist_mbids: string;
  duration_ms: number | null;
  caa_release_mbid: string | null;
  caa_id: string | null;
  client: string | null;
}

interface MetaRow {
  complete: number;
  synced_at: number | null;
  rewalk_from: number | null;
  count_checked_at: number | null;
  deleted: string;
}

function parseJsonArray<T>(raw: string): T[] {
  try {
    const v = JSON.parse(raw);
    return Array.isArray(v) ? (v as T[]) : [];
  } catch {
    return [];
  }
}

function fromRow(r: ListenRow): StoredListen {
  return {
    ts: r.ts,
    msid: r.msid,
    track: r.track,
    artist: r.artist,
    release: r.release,
    recordingMbid: r.recording_mbid,
    releaseMbid: r.release_mbid,
    releaseGroupMbid: r.release_group_mbid,
    artistMbids: parseJsonArray<string>(r.artist_mbids).filter((m) => typeof m === "string"),
    durationMs: r.duration_ms,
    caaReleaseMbid: r.caa_release_mbid,
    caaId: r.caa_id,
    client: r.client ?? null,
  };
}

/** Owners are matched case-insensitively, like ListenBrainz user names. */
const ownerId = (owner: string) => owner.toLowerCase();

/**
 * The stored history of `owner` (newest first) and the keys on disk, or
 * null when the database holds nothing for this owner yet.
 */
export function readHistory(
  db: Sqlite,
  owner: string,
): { file: HistoryFile; persisted: Persisted } | null {
  const meta = db
    .prepare<[string], MetaRow>(
      "SELECT complete, synced_at, rewalk_from, count_checked_at, deleted FROM history_meta WHERE owner = ?",
    )
    .get(ownerId(owner));
  if (!meta) return null;
  const rows = db
    .prepare<[string], ListenRow>(
      `SELECT key, ts, msid, track, artist, release, recording_mbid, release_mbid,
              release_group_mbid, artist_mbids, duration_ms, caa_release_mbid, caa_id, client
       FROM listens WHERE owner = ? ORDER BY ts DESC, key ASC`,
    )
    .all(ownerId(owner));
  const persisted: Persisted = new Map();
  const listens = rows.map((r) => {
    const l = fromRow(r);
    persisted.set(r.key, l);
    return l;
  });
  const deleted = parseJsonArray<Tombstone>(meta.deleted).filter(
    (t) => !!t && typeof t.ts === "number" && typeof t.msid === "string" && typeof t.at === "number",
  );
  return {
    file: {
      version: HISTORY_VERSION,
      user: owner,
      listens,
      complete: meta.complete === 1,
      syncedAt: meta.synced_at,
      rewalkFrom: meta.rewalk_from,
      countCheckedAt: meta.count_checked_at,
      deleted,
    },
    persisted,
  };
}

/** What is on disk: listen key → the listen object last written. */
export type Persisted = Map<string, StoredListen>;

/**
 * Save `file`, writing only what changed since `persisted`. Returns the
 * new map of what is on disk. One transaction: a crash
 * leaves the previous state, never half of a save.
 */
export function writeHistory(db: Sqlite, file: HistoryFile, persisted: Persisted): Persisted {
  const owner = ownerId(file.user);
  const insert = db.prepare(
    `INSERT INTO listens (owner, key, ts, msid, track, artist, release, recording_mbid, release_mbid,
       release_group_mbid, artist_mbids, duration_ms, caa_release_mbid, caa_id, client)
     VALUES (@owner, @key, @ts, @msid, @track, @artist, @release, @recording_mbid, @release_mbid,
       @release_group_mbid, @artist_mbids, @duration_ms, @caa_release_mbid, @caa_id, @client)
     ON CONFLICT (owner, key) DO UPDATE SET
       track = excluded.track, artist = excluded.artist, release = excluded.release,
       recording_mbid = excluded.recording_mbid, release_mbid = excluded.release_mbid,
       release_group_mbid = excluded.release_group_mbid, artist_mbids = excluded.artist_mbids,
       duration_ms = excluded.duration_ms, caa_release_mbid = excluded.caa_release_mbid,
       caa_id = excluded.caa_id, client = excluded.client`,
  );
  const remove = db.prepare("DELETE FROM listens WHERE owner = ? AND key = ?");
  const meta = db.prepare(
    `INSERT INTO history_meta (owner, complete, synced_at, rewalk_from, count_checked_at, deleted)
     VALUES (?, ?, ?, ?, ?, ?)
     ON CONFLICT (owner) DO UPDATE SET complete = excluded.complete, synced_at = excluded.synced_at,
       rewalk_from = excluded.rewalk_from, count_checked_at = excluded.count_checked_at,
       deleted = excluded.deleted`,
  );

  const next: Persisted = new Map();
  db.transaction(() => {
    for (const l of file.listens) {
      const key = listenKey(l);
      if (next.has(key)) continue;
      next.set(key, l);
      // Same object as last written: unchanged, skip.
      if (persisted.get(key) === l) continue;
      insert.run({
        owner,
        key,
        ts: l.ts,
        msid: l.msid,
        track: l.track,
        artist: l.artist,
        release: l.release,
        recording_mbid: l.recordingMbid,
        release_mbid: l.releaseMbid,
        release_group_mbid: l.releaseGroupMbid,
        artist_mbids: JSON.stringify(l.artistMbids ?? []),
        duration_ms: l.durationMs,
        caa_release_mbid: l.caaReleaseMbid,
        caa_id: l.caaId,
        client: l.client ?? null,
      });
    }
    for (const key of persisted.keys()) if (!next.has(key)) remove.run(owner, key);
    meta.run(
      owner,
      file.complete ? 1 : 0,
      file.syncedAt,
      file.rewalkFrom ?? null,
      file.countCheckedAt ?? null,
      JSON.stringify(file.deleted ?? []),
    );
  })();
  return next;
}
