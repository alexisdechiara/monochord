import { test } from "node:test";
import assert from "node:assert/strict";
import { createLastGood } from "./last-good.ts";

function harness(over: { maxValueLength?: number; failing?: boolean } = {}) {
  let t = 1_800_000_000_000;
  const data = new Map<string, { value: string; ex?: number }>();
  const store = {
    async get(key: string) {
      if (over.failing) throw new Error("database is locked");
      return data.get(key)?.value ?? null;
    },
    async set(key: string, value: string, opts?: { ex?: number }) {
      if (over.failing) throw new Error("database is locked");
      data.set(key, { value, ex: opts?.ex });
    },
  };
  const lastGood = createLastGood({
    store,
    keepMs: 30 * 86_400_000,
    maxValueLength: over.maxValueLength ?? 1_000,
    now: () => t,
  });
  return {
    lastGood,
    data,
    advance: (ms: number) => {
      t += ms;
    },
  };
}

test("gives back what was stored, with when", async () => {
  const { lastGood, data, advance } = harness();
  await lastGood.remember("GET /1/user/someone/listens?count=20", { listens: [1, 2] });
  advance(3_600_000);
  const kept = await lastGood.recall("GET /1/user/someone/listens?count=20");
  assert.deepEqual(kept?.value, { listens: [1, 2] });
  assert.equal(kept?.savedAt, 1_800_000_000_000);
  assert.equal(data.get("GET /1/user/someone/listens?count=20")?.ex, 30 * 86_400);
  assert.equal(await lastGood.recall("GET /1/other"), null);
});

test("an answer that is too old no longer stands in", async () => {
  const { lastGood, advance } = harness();
  await lastGood.remember("k", 1);
  advance(30 * 86_400_000 - 1);
  assert.notEqual(await lastGood.recall("k"), null);
  advance(1);
  assert.equal(await lastGood.recall("k"), null);
});

test("large values are not kept, and don't replace a smaller one", async () => {
  const { lastGood } = harness({ maxValueLength: 40 });
  await lastGood.remember("k", "small");
  await lastGood.remember("k", "x".repeat(100));
  assert.equal((await lastGood.recall("k"))?.value, "small");
});

test("after the owner changed something, earlier answers under that prefix don't count", async () => {
  const { lastGood, advance } = harness();
  await lastGood.remember("GET /1/user/someone/listens?count=20", "before");
  await lastGood.remember("GET /1/stats/artist/x/listeners", "unrelated");
  advance(1_000);
  lastGood.forgetPrefix("GET /1/user/someone/listens");
  assert.equal(await lastGood.recall("GET /1/user/someone/listens?count=20"), null);
  assert.equal((await lastGood.recall("GET /1/stats/artist/x/listeners"))?.value, "unrelated");

  // What is stored afterwards counts again.
  advance(1_000);
  await lastGood.remember("GET /1/user/someone/listens?count=20", "after");
  assert.equal((await lastGood.recall("GET /1/user/someone/listens?count=20"))?.value, "after");
});

test("a store that fails or holds garbage never breaks a call", async () => {
  const failing = harness({ failing: true });
  await failing.lastGood.remember("k", 1);
  assert.equal(await failing.lastGood.recall("k"), null);

  const { lastGood, data } = harness();
  data.set("bad", { value: "<html>" });
  data.set("odd", { value: JSON.stringify({ d: 1 }) });
  data.set("null", { value: "null" });
  assert.equal(await lastGood.recall("bad"), null);
  assert.equal(await lastGood.recall("odd"), null);
  assert.equal(await lastGood.recall("null"), null);
  // A value that can't be serialized is skipped.
  const loop: Record<string, unknown> = {};
  loop.self = loop;
  await lastGood.remember("loop", loop);
  assert.equal(await lastGood.recall("loop"), null);
});
