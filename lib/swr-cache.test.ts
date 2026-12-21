import { test } from "node:test";
import assert from "node:assert/strict";
import { createSwrCache } from "./swr-cache.ts";

const flush = () => new Promise<void>((resolve) => setImmediate(resolve));
const POLICY = { freshMs: 60_000, staleMs: 600_000 };

function harness(maxEntries = 100) {
  let t = 1_000_000;
  const cache = createSwrCache({ maxEntries, now: () => t });
  return {
    cache,
    advance: (ms: number) => {
      t += ms;
    },
  };
}

/** A loader whose answers are released by hand. */
function manual<T>() {
  const calls: { resolve: (v: T) => void; reject: (e: Error) => void }[] = [];
  const load = () =>
    new Promise<T>((resolve, reject) => {
      calls.push({ resolve, reject });
    });
  return { load, calls };
}

test("serves a fresh value without calling again", async () => {
  const { cache, advance } = harness();
  let calls = 0;
  const load = async () => `v${++calls}`;
  assert.equal(await cache.get("k", POLICY, load), "v1");
  advance(59_999);
  assert.equal(await cache.get("k", POLICY, load), "v1");
  assert.equal(calls, 1);
});

test("readers of the same key share one load", async () => {
  const { cache } = harness();
  const m = manual<string>();
  const a = cache.get("k", POLICY, m.load);
  const b = cache.get("k", POLICY, m.load);
  const other = cache.get("other", POLICY, m.load);
  assert.equal(m.calls.length, 2);
  m.calls[0].resolve("one");
  m.calls[1].resolve("two");
  assert.deepEqual(await Promise.all([a, b, other]), ["one", "one", "two"]);
});

test("a stale value is served at once and refreshed behind the reader's back", async () => {
  const { cache, advance } = harness();
  let calls = 0;
  const m = manual<string>();
  await cache.get("k", POLICY, async () => "old");
  advance(60_000);
  const load = () => {
    calls += 1;
    return m.load();
  };
  // Three readers while the refresh is out: all get the old value, one call is made.
  assert.equal(await cache.get("k", POLICY, load), "old");
  assert.equal(await cache.get("k", POLICY, load), "old");
  assert.equal(await cache.get("k", POLICY, load), "old");
  assert.equal(calls, 1);
  m.calls[0].resolve("new");
  await flush();
  assert.equal(await cache.get("k", POLICY, load), "new");
  assert.equal(calls, 1);
});

test("a failed refresh keeps the old value and waits before trying again", async () => {
  const { cache, advance } = harness();
  let calls = 0;
  const failing = async () => {
    calls += 1;
    throw new Error("down");
  };
  await cache.get("k", POLICY, async () => "old");
  advance(61_000);
  assert.equal(await cache.get("k", POLICY, failing), "old");
  await flush();
  assert.equal(calls, 1);
  // Readers in the next minute don't trigger another call.
  advance(59_000);
  assert.equal(await cache.get("k", POLICY, failing), "old");
  await flush();
  assert.equal(calls, 1);
  advance(1_000);
  assert.equal(await cache.get("k", POLICY, failing), "old");
  await flush();
  assert.equal(calls, 2);
});

test("past the stale window the reader waits, and a failure reaches them", async () => {
  const { cache, advance } = harness();
  await cache.get("k", POLICY, async () => "old");
  advance(660_000);
  await assert.rejects(
    cache.get("k", POLICY, async () => {
      throw new Error("down");
    }),
    /down/,
  );
  // Nothing was stored by the failure, and the old value is gone.
  assert.equal(cache.size(), 0);
  assert.equal(await cache.get("k", POLICY, async () => "back"), "back");
});

test("a loader that throws synchronously is a rejected load, not a crash", async () => {
  const { cache } = harness();
  const boom = (() => {
    throw new Error("sync");
  }) as unknown as () => Promise<string>;
  await assert.rejects(cache.get("k", POLICY, boom), /sync/);
  assert.equal(await cache.get("k", POLICY, async () => "ok"), "ok");
});

test("invalidate forgets matching entries only", async () => {
  const { cache } = harness();
  await cache.get("user/a/listens", POLICY, async () => 1);
  await cache.get("user/a/loves", POLICY, async () => 2);
  await cache.get("artist/x", POLICY, async () => 3);
  assert.equal(cache.invalidate((key) => key.startsWith("user/a/l")), 2);
  assert.equal(cache.size(), 1);
  assert.equal(await cache.get("user/a/listens", POLICY, async () => 10), 10);
  assert.equal(await cache.get("artist/x", POLICY, async () => 30), 3);
});

test("a load already on its way when its key is invalidated doesn't store its answer", async () => {
  const { cache } = harness();
  const before = manual<string>();
  const early = cache.get("k", POLICY, before.load);
  cache.invalidate(() => true);
  // A reader arriving after the change starts its own load.
  const after = manual<string>();
  const late = cache.get("k", POLICY, after.load);
  assert.equal(after.calls.length, 1);
  after.calls[0].resolve("after the change");
  assert.equal(await late, "after the change");
  // The earlier reader still gets what it asked for, but it isn't kept.
  before.calls[0].resolve("before the change");
  assert.equal(await early, "before the change");
  assert.equal(await cache.get("k", POLICY, async () => "unused"), "after the change");
});

test("keeps at most maxEntries, dropping the least recently used", async () => {
  const { cache } = harness(2);
  await cache.get("a", POLICY, async () => 1);
  await cache.get("b", POLICY, async () => 2);
  await cache.get("a", POLICY, async () => 0);
  await cache.get("c", POLICY, async () => 3);
  assert.equal(cache.size(), 2);
  assert.equal(await cache.get("a", POLICY, async () => "reloaded"), 1);
  assert.equal(await cache.get("b", POLICY, async () => "reloaded"), "reloaded");
});

test("with a weight budget, heavy values push the oldest out and oversized ones aren't kept", async () => {
  let t = 0;
  const cache = createSwrCache({
    maxEntries: 100,
    maxWeight: 10,
    weigh: (value) => String(value).length,
    now: () => t,
  });
  await cache.get("a", POLICY, async () => "aaaa");
  await cache.get("b", POLICY, async () => "bbbb");
  t += 1;
  await cache.get("c", POLICY, async () => "cccc");
  // 12 > 10: the oldest went.
  assert.equal(cache.size(), 2);
  assert.equal(await cache.get("a", POLICY, async () => "again"), "again");

  // Heavier than the whole budget: answered, not stored, nothing else evicted for it.
  const before = cache.size();
  assert.equal(await cache.get("huge", POLICY, async () => "x".repeat(11)), "x".repeat(11));
  assert.equal(cache.size(), before);

  // Replacing a value counts its new weight only.
  cache.invalidate(() => true);
  await cache.get("k", POLICY, async () => "12345678");
  t += 60_000 + 600_000;
  await cache.get("k", POLICY, async () => "1234");
  await cache.get("l", POLICY, async () => "123456");
  assert.equal(cache.size(), 2);
});

test("a seeded value has its real age: served at once, then refreshed", async () => {
  let t = 10_000_000;
  const cache = createSwrCache({ maxEntries: 10, now: () => t });
  let calls = 0;
  const load = async () => `new${++calls}`;

  cache.seed("fresh", "kept", t - 59_000);
  assert.equal(await cache.get("fresh", POLICY, load), "kept");
  assert.equal(calls, 0);

  cache.seed("stale", "kept", t - 300_000);
  assert.equal(await cache.get("stale", POLICY, load), "kept");
  await flush();
  assert.equal(await cache.get("stale", POLICY, load), "new1");

  cache.seed("old", "kept", t - 660_000);
  assert.equal(await cache.get("old", POLICY, load), "new2");

  // Never over what is already held, nor from the future.
  cache.seed("old", "older", t - 1_000);
  assert.equal(await cache.get("old", POLICY, load), "new2");
  cache.seed("clock", "kept", t + 3_600_000);
  t += 60_000;
  assert.equal(await cache.get("clock", POLICY, load), "kept");
  await flush();
  assert.equal(await cache.get("clock", POLICY, load), "new3");
});
