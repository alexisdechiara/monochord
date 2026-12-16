// Run with: npm run test:unit   (node --test, native TypeScript)
import test from "node:test";
import assert from "node:assert/strict";
import { createShortMemo } from "./short-memo.ts";

test("concurrent callers share one call, then the value is reused until the TTL", async () => {
  const memo = createShortMemo();
  let t = 0;
  let calls = 0;
  const fn = async () => ++calls;
  const [a, b] = await Promise.all([memo.get("k", 5_000, fn, () => t), memo.get("k", 5_000, fn, () => t)]);
  assert.deepEqual([a, b, calls], [1, 1, 1]);
  t = 4_999;
  assert.equal(await memo.get("k", 5_000, fn, () => t), 1);
  t = 5_000;
  assert.equal(await memo.get("k", 5_000, fn, () => t), 2);
});

test("a failure isn't memoized", async () => {
  const memo = createShortMemo();
  await assert.rejects(memo.get("k", 5_000, async () => { throw new Error("x"); }));
  assert.equal(await memo.get("k", 5_000, async () => 7), 7);
});
