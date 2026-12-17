// Run with: npm run test:unit   (node --test, native TypeScript)
import test from "node:test";
import assert from "node:assert/strict";
import { createPersistentTier, type TierStore } from "./persistent-tier.ts";

function memoryStore(): TierStore & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return {
    data,
    async get(k) {
      return data.get(k) ?? null;
    },
    async set(k, v) {
      data.set(k, v);
    },
  };
}

const revive = (raw: unknown) => {
  if (typeof raw !== "number") throw new Error("bad shape");
  return raw;
};
const transient = (err: unknown) => err instanceof Error && err.message === "busy";

test("a fresh entry answers without loading; an old one reloads", async () => {
  let t = 0;
  const store = memoryStore();
  const tier = createPersistentTier({ store, staleMs: 10_000, now: () => t });
  let calls = 0;
  const load = async () => ++calls;
  assert.equal(await tier.get("k", 100, load, revive, transient), 1);
  t = 99;
  assert.equal(await tier.get("k", 100, load, revive, transient), 1);
  t = 100;
  assert.equal(await tier.get("k", 100, load, revive, transient), 2);
  assert.equal(calls, 2);
});

test("a stale entry stands in for a transient failure, within staleMs", async () => {
  let t = 0;
  const store = memoryStore();
  const tier = createPersistentTier({ store, staleMs: 1000, now: () => t });
  await tier.get("k", 10, async () => 7, revive, transient);
  t = 500;
  const busy = async (): Promise<number> => {
    throw new Error("busy");
  };
  assert.equal(await tier.get("k", 10, busy, revive, transient), 7);
  t = 1000;
  await assert.rejects(tier.get("k", 10, busy, revive, transient), /busy/);
});

test("a permanent failure is not hidden by a stale entry", async () => {
  let t = 0;
  const tier = createPersistentTier({ store: memoryStore(), staleMs: 1000, now: () => t });
  await tier.get("k", 10, async () => 7, revive, transient);
  t = 50;
  await assert.rejects(
    tier.get("k", 10, async () => { throw new Error("404"); }, revive, transient),
    /404/,
  );
});

test("an entry that no longer parses reads as missing", async () => {
  const store = memoryStore();
  store.data.set("k", JSON.stringify({ t: 0, d: "not a number" }));
  store.data.set("j", "{broken");
  const tier = createPersistentTier({ store, staleMs: 1000, now: () => 1 });
  assert.equal(await tier.get("k", 100, async () => 3, revive, transient), 3);
  assert.equal(await tier.get("j", 100, async () => 4, revive, transient), 4);
});

test("store errors never fail the call, and huge values are not stored", async () => {
  const broken: TierStore = {
    async get() { throw new Error("db down"); },
    async set() { throw new Error("db down"); },
  };
  const tier = createPersistentTier({ store: broken, staleMs: 1000 });
  assert.equal(await tier.get("k", 100, async () => 5, revive, transient), 5);

  const store = memoryStore();
  const small = createPersistentTier({ store, staleMs: 1000, maxValueLength: 20 });
  await small.get("big", 100, async () => 123456789012345, revive, transient);
  assert.equal(store.data.has("big"), false);
});

test("entries are stored with an expiry of staleMs", async () => {
  let ex: number | undefined;
  const store: TierStore = {
    async get() { return null; },
    async set(_k, _v, o) { ex = o?.ex; },
  };
  await createPersistentTier({ store, staleMs: 30 * 86_400_000 }).get("k", 1, async () => 1, revive, transient);
  assert.equal(ex, 30 * 86_400);
});
