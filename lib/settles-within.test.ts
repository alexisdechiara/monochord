import assert from "node:assert/strict";
import { test } from "node:test";

import { settlesWithin } from "./settles-within.ts";

const after = (ms: number) => new Promise<string>((resolve) => setTimeout(() => resolve("done"), ms));

test("true for a promise that resolves or rejects in time", async () => {
  assert.equal(await settlesWithin(Promise.resolve(1), 50), true);
  assert.equal(await settlesWithin(Promise.reject(new Error("no")), 50), true);
  assert.equal(await settlesWithin(after(5), 200), true);
});

test("false once the time is up, and the promise still gives its value", async () => {
  const slow = after(40);
  assert.equal(await settlesWithin(slow, 5), false);
  assert.equal(await slow, "done");
});

test("a rejection after the time is up is not an unhandled one", async () => {
  const unhandled: unknown[] = [];
  const listener = (err: unknown) => unhandled.push(err);
  process.on("unhandledRejection", listener);
  try {
    const failsLate = new Promise((_, reject) => setTimeout(() => reject(new Error("late")), 15));
    assert.equal(await settlesWithin(failsLate, 2), false);
    await after(40);
    assert.deepEqual(unhandled, []);
  } finally {
    process.off("unhandledRejection", listener);
  }
});
