/**
 * Drizzle schema of Monochord's SQLite database (`DATA_DIR/monochord.db`).
 * The tables are created by the SQL in `lib/db/migrations.ts`; this file
 * only types them for queries. Keep both in step.
 */
import { integer, primaryKey, sqliteTable, text, unique } from "drizzle-orm/sqlite-core";

/** One row per listen of the owner's history (see `lib/listen-history.ts`). */
export const listens = sqliteTable("listens", {
  owner: text("owner").notNull(),
  /** `listenKey()`: same second + same recording = same listen. */
  key: text("key").notNull(),
  ts: integer("ts").notNull(),
  msid: text("msid"),
  track: text("track").notNull(),
  artist: text("artist").notNull(),
  release: text("release"),
  recordingMbid: text("recording_mbid"),
  releaseMbid: text("release_mbid"),
  releaseGroupMbid: text("release_group_mbid"),
  /** JSON array of artist MBIDs. */
  artistMbids: text("artist_mbids").notNull(),
  durationMs: integer("duration_ms"),
  caaReleaseMbid: text("caa_release_mbid"),
  caaId: text("caa_id"),
  client: text("client"),
}, (t) => [primaryKey({ columns: [t.owner, t.key] })]);

/** Sync state of the history, one row per owner. */
export const historyMeta = sqliteTable("history_meta", {
  owner: text("owner").primaryKey(),
  complete: integer("complete", { mode: "boolean" }).notNull(),
  syncedAt: integer("synced_at"),
  rewalkFrom: integer("rewalk_from"),
  countCheckedAt: integer("count_checked_at"),
  /** JSON array of tombstones (`{ ts, msid, at }`), a handful at most. */
  deleted: text("deleted").notNull(),
});

/** Key/value caches (lookups of photos and covers…), one `store` each. */
export const kv = sqliteTable("kv", {
  store: text("store").notNull(),
  key: text("key").notNull(),
  value: text("value").notNull(),
  /** Expiry, unix ms; null = never. */
  exp: integer("exp"),
  /** Last write, unix ms: oldest writes are evicted first. */
  updatedAt: integer("updated_at").notNull(),
}, (t) => [primaryKey({ columns: [t.store, t.key] })]);

/** Owner-editable settings (theme, layout…), one JSON value per key. */
export const settings = sqliteTable("settings", {
  key: text("key").primaryKey(),
  value: text("value").notNull(),
  updatedAt: integer("updated_at").notNull(),
});

/** Covers and photos converted to AVIF / WebP, kept within a size budget. */
export const images = sqliteTable("images", {
  /** `<sha256 of the source URL>-<width>`; files are `<key>.avif` / `.webp`. */
  key: text("key").primaryKey(),
  /** Both files together. */
  bytes: integer("bytes").notNull(),
  createdAt: integer("created_at").notNull(),
  /** Last served, unix ms (updated at most once an hour): least recent go first. */
  accessedAt: integer("accessed_at").notNull(),
});

/** One row per optional AI call (`lib/ai/`), for the budget and the admin counter. */
export const aiUsage = sqliteTable("ai_usage", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  /** Unix ms. */
  ts: integer("ts").notNull(),
  /** Usage id from `AI_USAGES` (`lib/ai/usages.ts`), or `test`. */
  usage: text("usage").notNull(),
  provider: text("provider").notNull(),
  model: text("model").notNull(),
  inputTokens: integer("input_tokens").notNull(),
  outputTokens: integer("output_tokens").notNull(),
  cacheReadTokens: integer("cache_read_tokens").notNull(),
  /** Millionths of a US dollar. */
  costMicroUsd: integer("cost_micro_usd").notNull(),
  ok: integer("ok", { mode: "boolean" }).notNull(),
  /** Error code when `ok` is false. */
  error: text("error"),
  /** Answered from the response cache: no tokens spent. */
  cached: integer("cached", { mode: "boolean" }).notNull(),
});

/** Changes waiting for ListenBrainz to answer (`lib/outbox.ts`). */
export const pendingActions = sqliteTable("pending_actions", {
  /** New for each action, also when it replaces one with the same key. */
  id: integer("id").primaryKey({ autoIncrement: true }),
  /** Lower case. */
  owner: text("owner").notNull(),
  /** `outboxKey()`: what the action is about. */
  key: text("key").notNull(),
  /** JSON of an `OutboxAction`. */
  action: text("action").notNull(),
  /** Unix ms. */
  createdAt: integer("created_at").notNull(),
  /** `ListenBrainzErrorKey` of the last try. */
  reason: text("reason").notNull(),
  /** ListenBrainz refused it: not sent again by itself. */
  refused: integer("refused", { mode: "boolean" }).notNull(),
}, (t) => [unique().on(t.owner, t.key)]);
