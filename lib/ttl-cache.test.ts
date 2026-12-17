// Run with: npm run test:unit   (node --test, native TypeScript)
import test from "node:test";
import assert from "node:assert/strict";
import { createTtlCache } from "./ttl-cache.ts";

test("concurrent loads share one call, then expire after the TTL", async () => {
  let t = 0;
  let calls = 0;
  const c = createTtlCache<number>(10, () => t);
  const load = async () => ++calls;
  assert.deepEqual(await Promise.all([c.get("k", 100, load), c.get("k", 100, load)]), [1, 1]);
  t = 99;
  assert.equal(await c.get("k", 100, load), 1);
  t = 100;
  assert.equal(await c.get("k", 100, load), 2);
});

test("failures are not cached", async () => {
  const c = createTtlCache<number>(10);
  await assert.rejects(c.get("k", 100, async () => { throw new Error("x"); }));
  assert.equal(await c.get("k", 100, async () => 3), 3);
});

test("the oldest entry goes first past the cap", async () => {
  const c = createTtlCache<string>(2);
  await c.get("a", 1000, async () => "a");
  await c.get("b", 1000, async () => "b");
  await c.get("c", 1000, async () => "c");
  assert.equal(c.peek("a"), undefined);
  assert.equal(c.peek("b"), "b");
  assert.equal(c.size(), 2);
});
