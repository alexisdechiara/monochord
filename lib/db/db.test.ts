import assert from "node:assert/strict";
import { test } from "node:test";

import { MIGRATIONS } from "./migrations.ts";
import { migrate, openDatabase } from "./open.ts";
import { createKvStore } from "./kv-store.ts";
import { AI_USAGE_KEEP_MS, aiLastCall, aiTotalsByUsage, aiTotalsSince, logAiUsage, pruneAiUsage, aiCachedHitsSince } from "./ai-usage-store.ts";
import { createOutboxStore } from "./outbox-store.ts";
import { readHistory, writeHistory } from "./history-store.ts";
import { backupFileName, backupsToDrop, isBackupDue } from "./backup-core.ts";
import type { HistoryFile, StoredListen } from "../listen-history-core.ts";

const fresh = () => {
  const db = openDatabase(":memory:");
  migrate(db);
  return db;
};

const listen = (ts: number, msid: string, extra: Partial<StoredListen> = {}): StoredListen => ({
  ts,
  msid,
  track: `Track ${ts}`,
  artist: "Pomme",
  release: null,
  recordingMbid: null,
  releaseMbid: null,
  releaseGroupMbid: null,
  artistMbids: ["a1"],
  durationMs: null,
  caaReleaseMbid: null,
  caaId: null,
  client: null,
  ...extra,
});

const history = (listens: StoredListen[], extra: Partial<HistoryFile> = {}): HistoryFile => ({
  version: 1,
  user: "Owner",
  listens,
  complete: true,
  syncedAt: 1000,
  ...extra,
});

test("migrations run once and record the version", () => {
  const db = openDatabase(":memory:");
  assert.equal(migrate(db), MIGRATIONS.length);
  assert.equal(migrate(db), 0);
  assert.equal(db.pragma("user_version", { simple: true }), MIGRATIONS.length);
});

test("a failing migration leaves the database at the previous version", () => {
  const db = openDatabase(":memory:");
  assert.throws(() => migrate(db, ["CREATE TABLE a (x)", "CREATE TABLE b (x); NOT SQL"]));
  assert.equal(db.pragma("user_version", { simple: true }), 1);
  const tables = db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all();
  assert.deepEqual(tables, [{ name: "a" }]);
});

test("kv store: get, expiry, overwrite", () => {
  const kv = createKvStore(fresh(), "images");
  kv.set("a", "1", undefined, 0);
  kv.set("b", "2", 10, 0);
  assert.deepEqual(kv.mget(["a", "b", "c"], 5_000), ["1", "2", null]);
  assert.deepEqual(kv.mget(["b"], 10_000), [null]);
  kv.set("a", "3", undefined, 1);
  assert.deepEqual(kv.mget(["a"], 2), ["3"]);
});

test("kv store: stores are separate namespaces", () => {
  const db = fresh();
  createKvStore(db, "one").set("k", "1");
  assert.deepEqual(createKvStore(db, "two").mget(["k"]), [null]);
});

test("kv store: prune drops expired then the oldest writes", () => {
  const kv = createKvStore(fresh(), "s");
  for (let i = 0; i < 5; i++) kv.set(`k${i}`, "v", undefined, i);
  kv.set("old", "v", 1, 0);
  assert.equal(kv.prune(10_000, 3), 3);
  assert.equal(kv.count(), 3);
  assert.deepEqual(kv.mget(["k0", "k1", "k2", "k3", "k4"], 10_000), [null, null, "v", "v", "v"]);
});

test("kv store: import keeps live entries and never overwrites", () => {
  const kv = createKvStore(fresh(), "s");
  kv.set("kept", "new", undefined, 0);
  kv.importEntries(
    [
      { key: "kept", value: "old", exp: null },
      { key: "live", value: "x", exp: 9_000 },
      { key: "dead", value: "y", exp: 10 },
    ],
    100,
  );
  assert.deepEqual(kv.mget(["kept", "live", "dead"], 100), ["new", "x", null]);
});

test("history: nothing stored reads as null", () => {
  assert.equal(readHistory(fresh(), "owner"), null);
});

test("history: round trip keeps order, fields and meta", () => {
  const db = fresh();
  const file = history([listen(3, "m3", { artistMbids: ["x", "y"], client: "Metrolist" }), listen(1, "m1")], {
    complete: false,
    rewalkFrom: 42,
    countCheckedAt: 7,
    deleted: [{ ts: 9, msid: "m9", at: 5 }],
  });
  writeHistory(db, file, new Map());
  const read = readHistory(db, "OWNER");
  assert.ok(read);
  assert.deepEqual(read.file.listens, file.listens);
  assert.equal(read.file.complete, false);
  assert.equal(read.file.rewalkFrom, 42);
  assert.equal(read.file.countCheckedAt, 7);
  assert.deepEqual(read.file.deleted, [{ ts: 9, msid: "m9", at: 5 }]);
  assert.equal(read.persisted.size, 2);
});

test("history: saves are incremental (new, replaced and removed listens)", () => {
  const db = fresh();
  const a = listen(1, "a");
  const b = listen(2, "b");
  let persisted = writeHistory(db, history([b, a]), new Map());
  // Unchanged objects are skipped: only the new listen and the remapped
  // one are written, and the dropped one is deleted.
  const remapped = { ...b, recordingMbid: "rec" };
  const c = listen(3, "c");
  const before = db.prepare("SELECT total_changes() AS n").get() as { n: number };
  persisted = writeHistory(db, history([c, remapped]), persisted);
  const after = db.prepare("SELECT total_changes() AS n").get() as { n: number };
  // c inserted, b updated, a deleted, meta upserted = 4 changes.
  assert.equal(after.n - before.n, 4);
  const read = readHistory(db, "owner");
  assert.ok(read);
  assert.deepEqual(read.file.listens.map((l) => [l.ts, l.recordingMbid]), [
    [3, null],
    [2, "rec"],
  ]);
  assert.equal(persisted.size, 2);
});

test("history: owners are kept apart", () => {
  const db = fresh();
  writeHistory(db, history([listen(1, "a")]), new Map());
  writeHistory(db, { ...history([listen(2, "b")]), user: "Other" }, new Map());
  assert.deepEqual(readHistory(db, "owner")?.file.listens.map((l) => l.msid), ["a"]);
  assert.deepEqual(readHistory(db, "other")?.file.listens.map((l) => l.msid), ["b"]);
});

test("backups: one per UTC day, the newest kept", () => {
  assert.equal(backupFileName(new Date("2026-12-17T23:30:00Z")), "monochord-2026-12-17.db");
  assert.equal(isBackupDue(["monochord-2026-12-17.db"], "monochord-2026-12-17.db"), false);
  assert.equal(isBackupDue(["monochord-2026-12-16.db"], "monochord-2026-12-17.db"), true);
  const names = ["monochord-2026-12-03.db", "monochord-2026-12-01.db", "monochord-2026-12-02.db"];
  assert.deepEqual(backupsToDrop(names, 2), ["monochord-2026-12-01.db"]);
  assert.deepEqual(backupsToDrop(names, 5), []);
});

test("settings: JSON round trip, overwrite and delete", async () => {
  const { readSetting, writeSetting } = await import("./settings-store.ts");
  const db = fresh();
  assert.equal(readSetting(db, "theme"), undefined);
  writeSetting(db, "theme", { name: "Vinyle", radius: 0.5 });
  assert.deepEqual(readSetting(db, "theme"), { name: "Vinyle", radius: 0.5 });
  writeSetting(db, "theme", { name: "Studio" });
  assert.deepEqual(readSetting(db, "theme"), { name: "Studio" });
  writeSetting(db, "theme", undefined);
  assert.equal(readSetting(db, "theme"), undefined);
});

test("image rows: totals, touch throttling and least-recently-served eviction", async () => {
  const { recordImage, touchImage, imageTotals, evictOverBudget, clearImages, TOUCH_EVERY_MS } = await import(
    "./image-store.ts"
  );
  const db = fresh();
  recordImage(db, "a", 100, 1_000);
  recordImage(db, "b", 100, 2_000);
  recordImage(db, "c", 100, 3_000);
  assert.deepEqual(imageTotals(db), { count: 3, bytes: 300 });
  // "a" served again much later: now the most recent.
  touchImage(db, "a", 1_000 + TOUCH_EVERY_MS + 1);
  assert.deepEqual(evictOverBudget(db, 150), ["b", "c"]);
  assert.deepEqual(imageTotals(db), { count: 1, bytes: 100 });
  assert.deepEqual(evictOverBudget(db, 150), []);
  assert.equal(clearImages(db), 1);
});

test("ai usage log sums tokens and cost per month and usage, cached answers apart", () => {
  const db = fresh();
  const row = { provider: "anthropic", model: "claude-haiku-5-5", cacheReadTokens: 0, ok: true };
  logAiUsage(db, { ...row, ts: 100, usage: "a", inputTokens: 10, outputTokens: 5, costMicroUsd: 7 });
  logAiUsage(db, { ...row, ts: 200, usage: "a", inputTokens: 20, outputTokens: 5, costMicroUsd: 3 });
  logAiUsage(db, { ...row, ts: 300, usage: "b", inputTokens: 1, outputTokens: 1, costMicroUsd: 1 });
  logAiUsage(db, { ...row, ts: 400, usage: "a", inputTokens: 0, outputTokens: 0, costMicroUsd: 0, cached: true });
  logAiUsage(db, { ...row, ts: 500, usage: "a", inputTokens: 0, outputTokens: 0, costMicroUsd: 0, ok: false, error: "auth" });
  const all = aiTotalsSince(db, 0);
  assert.equal(all.calls, 4);
  assert.equal(all.inputTokens, 31);
  assert.equal(all.costMicroUsd, 11);
  assert.equal(aiTotalsSince(db, 150, "a").inputTokens, 20);
  assert.equal(aiCachedHitsSince(db, 0), 1);
  assert.deepEqual(aiTotalsByUsage(db, 0).map((r) => r.usage), ["a", "b"]);
  assert.deepEqual(aiLastCall(db, "a"), { ts: 500, ok: false, error: "auth" });
  assert.equal(aiLastCall(db, "zzz"), null);
  assert.equal(pruneAiUsage(db, 250 + AI_USAGE_KEEP_MS), 2);
  assert.equal(aiTotalsSince(db, 0).calls, 2);
});

test("outbox: a newer action about the same thing replaces the kept one, under a new id", () => {
  const store = createOutboxStore(fresh());
  const love = { kind: "feedback", mbid: "m1", score: 1, track: null, artist: null } as const;
  store.put("Owner", love, "timeout", 10);
  store.put("owner", { kind: "delete", ts: 5, msid: "s1", listen: listen(5, "s1") }, "unavailable", 20);
  const [first] = store.list("OWNER");
  store.failed(first.id, "rejected", true);
  assert.equal(store.get("owner", first.id)?.refused, true);

  store.put("owner", { ...love, score: 0 }, "unreachable", 30);
  // A try that started with the old id can't touch the newer action.
  store.remove(first.id);
  assert.equal(store.get("owner", first.id), null);
  const kept = store.list("owner");
  assert.deepEqual(
    kept.map((p) => [p.action.kind, p.reason, p.refused, p.createdAt]),
    [
      ["delete", "unavailable", false, 20],
      ["feedback", "unreachable", false, 30],
    ],
  );
  assert.equal(kept[0].action.kind === "delete" && kept[0].action.listen?.track, "Track 5");

  assert.deepEqual(store.list("someone-else"), []);
  assert.equal(store.get("someone-else", kept[0].id), null);
  store.removeKey("owner", "feedback:m1");
  assert.deepEqual(store.list("owner").map((p) => p.action.kind), ["delete"]);
});
