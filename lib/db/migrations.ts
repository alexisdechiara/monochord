/**
 * Schema migrations, applied in order at startup. `PRAGMA user_version`
 * records how many ran. Never edit a migration that has shipped: add a
 * new one. Plain SQL so the Docker image needs no migration folder.
 */
export const MIGRATIONS: readonly string[] = [
  // 1. History, caches, settings.
  `
  CREATE TABLE listens (
    owner TEXT NOT NULL,
    key TEXT NOT NULL,
    ts INTEGER NOT NULL,
    msid TEXT,
    track TEXT NOT NULL,
    artist TEXT NOT NULL,
    release TEXT,
    recording_mbid TEXT,
    release_mbid TEXT,
    release_group_mbid TEXT,
    artist_mbids TEXT NOT NULL DEFAULT '[]',
    duration_ms INTEGER,
    caa_release_mbid TEXT,
    caa_id TEXT,
    client TEXT,
    PRIMARY KEY (owner, key)
  ) WITHOUT ROWID;
  CREATE INDEX listens_owner_ts ON listens (owner, ts DESC);
  CREATE TABLE history_meta (
    owner TEXT PRIMARY KEY,
    complete INTEGER NOT NULL DEFAULT 0,
    synced_at INTEGER,
    rewalk_from INTEGER,
    count_checked_at INTEGER,
    deleted TEXT NOT NULL DEFAULT '[]'
  );
  CREATE TABLE kv (
    store TEXT NOT NULL,
    key TEXT NOT NULL,
    value TEXT NOT NULL,
    exp INTEGER,
    updated_at INTEGER NOT NULL,
    PRIMARY KEY (store, key)
  ) WITHOUT ROWID;
  CREATE INDEX kv_store_updated ON kv (store, updated_at);
  CREATE TABLE settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL,
    updated_at INTEGER NOT NULL
  );
  `,
  // 2. Covers and photos converted to AVIF / WebP (lib/image-cache.ts):
  // one row per stored picture, for the size budget.
  `
  CREATE TABLE images (
    key TEXT PRIMARY KEY,
    bytes INTEGER NOT NULL,
    created_at INTEGER NOT NULL,
    accessed_at INTEGER NOT NULL
  ) WITHOUT ROWID;
  CREATE INDEX images_accessed ON images (accessed_at);
  `,
];
