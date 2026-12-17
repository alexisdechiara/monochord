// Run with: npm run test:unit   (node --test, native TypeScript)
import test from "node:test";
import assert from "node:assert/strict";
import { createRateQueue, QueueFullError } from "./rate-queue.ts";

/** Fake clock: timers fire when `advance` passes them. */
function fakeTime() {
  let t = 0;
  let timers: Array<{ at: number; fn: () => void }> = [];
  return {
    now: () => t,
    setTimer: (fn: () => void, ms: number) => void timers.push({ at: t + ms, fn }),
    async advance(ms: number) {
      const until = t + ms;
      for (;;) {
        timers.sort((a, b) => a.at - b.at);
        const next = timers[0];
        if (!next || next.at > until) break;
        timers = timers.slice(1);
        t = next.at;
        next.fn();
        await Promise.resolve();
      }
      t = until;
      await Promise.resolve();
    },
  };
}

test("one slot per interval", async () => {
  const time = fakeTime();
  const q = createRateQueue({ intervalMs: 1000, maxForeground: 10, maxBackground: 10, ...time });
  const order: string[] = [];
  for (const id of ["a", "b", "c"]) void q.slot("foreground").then(() => order.push(`${id}@${time.now()}`));
  await time.advance(0);
  assert.deepEqual(order, ["a@0"]);
  await time.advance(2000);
  assert.deepEqual(order, ["a@0", "b@1000", "c@2000"]);
});

test("a visitor's call overtakes waiting background work", async () => {
  const time = fakeTime();
  const q = createRateQueue({ intervalMs: 1000, maxForeground: 10, maxBackground: 10, ...time });
  const order: string[] = [];
  void q.slot("background").then(() => order.push("bg1"));
  void q.slot("background").then(() => order.push("bg2"));
  await time.advance(0);
  void q.slot("foreground").then(() => order.push("fg"));
  await time.advance(2000);
  assert.deepEqual(order, ["bg1", "fg", "bg2"]);
});

test("each lane has its own cap", async () => {
  const time = fakeTime();
  const q = createRateQueue({ intervalMs: 1000, maxForeground: 1, maxBackground: 1, ...time });
  void q.slot("foreground");
  void q.slot("background");
  await assert.rejects(q.slot("background"), QueueFullError);
  await time.advance(0);
  assert.equal(q.depth("foreground"), 0); // the first one got its slot
  void q.slot("foreground");
  await assert.rejects(q.slot("foreground"), QueueFullError);
});

test("a background hold lets visitors through and delays background work", async () => {
  const time = fakeTime();
  const q = createRateQueue({ intervalMs: 1000, maxForeground: 10, maxBackground: 10, ...time });
  const order: string[] = [];
  q.holdBackground(5000);
  void q.slot("background").then(() => order.push(`bg@${time.now()}`));
  void q.slot("foreground").then(() => order.push(`fg@${time.now()}`));
  await time.advance(0);
  assert.deepEqual(order, ["fg@0"]);
  await time.advance(3000);
  assert.deepEqual(order, ["fg@0"]);
  await time.advance(3000);
  assert.deepEqual(order, ["fg@0", "bg@5000"]);
});

test("a hold with only background work waiting still wakes up", async () => {
  const time = fakeTime();
  const q = createRateQueue({ intervalMs: 1000, maxForeground: 10, maxBackground: 10, ...time });
  const order: string[] = [];
  q.holdBackground(2000);
  void q.slot("background").then(() => order.push(`bg@${time.now()}`));
  await time.advance(1999);
  assert.deepEqual(order, []);
  await time.advance(1);
  assert.deepEqual(order, ["bg@2000"]);
});
