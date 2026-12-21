import { test } from "node:test";
import assert from "node:assert/strict";
import { createUpstreamGate, GateRefusedError, type GateOptions, type GatePass, type GateRefusal } from "./upstream-gate.ts";

const flush = () => new Promise<void>((resolve) => setImmediate(resolve));

/** A gate on a hand-driven clock: nothing happens until `advance()`. */
function harness(over: Partial<GateOptions> = {}) {
  let t = 0;
  const timers: { at: number; fn: () => void }[] = [];
  const gate = createUpstreamGate({
    maxConcurrent: 2,
    backgroundSpacingMs: 1_000,
    maxWaiting: { foreground: 10, background: 10 },
    breakerThreshold: 3,
    breakerOpenMs: 10_000,
    breakerMaxMs: 40_000,
    foregroundRateWaitMs: 2_000,
    now: () => t,
    setTimer: (fn, ms) => timers.push({ at: t + ms, fn }),
    ...over,
  });
  async function advance(ms: number) {
    const end = t + ms;
    for (;;) {
      timers.sort((a, b) => a.at - b.at);
      const next = timers[0];
      if (!next || next.at > end) break;
      timers.shift();
      t = Math.max(t, next.at);
      next.fn();
      await flush();
    }
    t = end;
    await flush();
  }
  return { gate, advance };
}

interface Tracked {
  state: "waiting" | "in" | "refused";
  pass?: GatePass;
  refusal?: GateRefusal;
}

function track(p: Promise<GatePass>): Tracked {
  const tracked: Tracked = { state: "waiting" };
  p.then(
    (pass) => {
      tracked.state = "in";
      tracked.pass = pass;
    },
    (err) => {
      tracked.state = "refused";
      tracked.refusal = err instanceof GateRefusedError ? err.refusal : undefined;
    },
  );
  return tracked;
}

/** Enters, runs the call to its end with `outcome`, all at the current instant. */
async function call(gate: ReturnType<typeof harness>["gate"], outcome: "ok" | "answered" | "failed") {
  const c = track(gate.enter("foreground", 0));
  await flush();
  assert.equal(c.state, "in");
  c.pass!.done({ outcome });
  await flush();
}

test("lets a few calls in at a time, and visitors before background work", async () => {
  const { gate } = harness();
  const a = track(gate.enter("foreground", 5_000));
  const b = track(gate.enter("foreground", 5_000));
  const bg = track(gate.enter("background", 5_000));
  const c = track(gate.enter("foreground", 5_000));
  await flush();
  assert.deepEqual([a.state, b.state, bg.state, c.state], ["in", "in", "waiting", "waiting"]);
  assert.deepEqual(gate.stats().inFlight, 2);
  assert.deepEqual(gate.stats().waiting, 2);

  a.pass!.done({ outcome: "ok" });
  await flush();
  // The visitor's call goes first although the background one asked earlier.
  assert.deepEqual([bg.state, c.state], ["waiting", "in"]);

  b.pass!.done({ outcome: "ok" });
  await flush();
  assert.equal(bg.state, "in");
});

test("a pass can only be handed back once", async () => {
  const { gate } = harness();
  const a = track(gate.enter("foreground", 0));
  await flush();
  a.pass!.done({ outcome: "ok" });
  a.pass!.done({ outcome: "failed" });
  a.pass!.done({ outcome: "failed" });
  assert.equal(gate.stats().inFlight, 0);
  assert.equal(gate.stats().consecutiveFailures, 0);
});

test("starts background calls at least a second apart", async () => {
  const { gate, advance } = harness();
  const first = track(gate.enter("background", 30_000));
  await flush();
  assert.equal(first.state, "in");
  first.pass!.done({ outcome: "ok" });

  const second = track(gate.enter("background", 30_000));
  await advance(999);
  assert.equal(second.state, "waiting");
  await advance(1);
  assert.equal(second.state, "in");

  // A visitor's call is never spaced.
  const visitor = track(gate.enter("foreground", 0));
  await flush();
  assert.equal(visitor.state, "in");
});

test("gives up when no slot frees within the caller's budget", async () => {
  const { gate, advance } = harness({ maxConcurrent: 1 });
  const holder = track(gate.enter("foreground", 0));
  const waiter = track(gate.enter("foreground", 500));
  await advance(500);
  assert.equal(holder.state, "in");
  assert.equal(waiter.state, "waiting");
  await advance(1);
  assert.equal(waiter.state, "refused");
  assert.deepEqual(waiter.refusal, { reason: "busy" });
  // The slot it never got is still accounted for correctly.
  holder.pass!.done({ outcome: "ok" });
  assert.equal(gate.stats().inFlight, 0);
});

test("refuses at once when too many calls are already waiting", async () => {
  const { gate } = harness({ maxConcurrent: 1, maxWaiting: { foreground: 1, background: 0 } });
  track(gate.enter("foreground", 5_000));
  const queued = track(gate.enter("foreground", 5_000));
  const extra = track(gate.enter("foreground", 5_000));
  const background = track(gate.enter("background", 5_000));
  await flush();
  assert.equal(queued.state, "waiting");
  assert.deepEqual(extra.refusal, { reason: "busy" });
  assert.deepEqual(background.refusal, { reason: "busy" });
});

test("stops sending when the service says its window is used up", async () => {
  const { gate, advance } = harness();
  const a = track(gate.enter("foreground", 0));
  await flush();
  a.pass!.done({ outcome: "ok", remaining: 0, resetInMs: 1_500 });
  assert.equal(gate.stats().limitedForMs, 1_500);

  // A short wait: the visitor's call is held, then let through.
  const b = track(gate.enter("foreground", 10_000));
  await advance(1_499);
  assert.equal(b.state, "waiting");
  await advance(1);
  assert.equal(b.state, "in");
  assert.equal(gate.stats().limitedForMs, null);
});

test("a long rate-limit wait refuses visitors at once but lets background work wait", async () => {
  const { gate, advance } = harness();
  const a = track(gate.enter("foreground", 0));
  await flush();
  a.pass!.done({ outcome: "answered", limited: true, resetInMs: 8_000 });

  const visitor = track(gate.enter("foreground", 10_000));
  const background = track(gate.enter("background", 30_000));
  const impatient = track(gate.enter("background", 3_000));
  await flush();
  assert.deepEqual(visitor.refusal, { reason: "rateLimited", retryInMs: 8_000 });
  assert.deepEqual(impatient.refusal, { reason: "rateLimited", retryInMs: 8_000 });
  assert.equal(background.state, "waiting");
  await advance(8_000);
  assert.equal(background.state, "in");
  // Being told to slow down is not the service being down.
  assert.equal(gate.stats().consecutiveFailures, 0);
});

test("a 429 without a reset time waits five seconds, and absurd values are capped", async () => {
  const { gate } = harness();
  const a = track(gate.enter("foreground", 0));
  const b = track(gate.enter("foreground", 0));
  await flush();
  a.pass!.done({ outcome: "answered", limited: true });
  assert.equal(gate.stats().limitedForMs, 5_000);
  b.pass!.done({ outcome: "answered", limited: true, resetInMs: 86_400_000 });
  assert.equal(gate.stats().limitedForMs, 120_000);
});

test("pauses after failures in a row, then lets one probe through", async () => {
  const { gate, advance } = harness();
  await call(gate, "failed");
  await call(gate, "failed");
  assert.equal(gate.stats().pausedForMs, null);
  await call(gate, "failed");
  assert.equal(gate.stats().pausedForMs, 10_000);

  const refused = track(gate.enter("foreground", 5_000));
  await flush();
  assert.deepEqual(refused.refusal, { reason: "paused", retryInMs: 10_000 });

  await advance(10_000);
  const probe = track(gate.enter("foreground", 5_000));
  const other = track(gate.enter("foreground", 5_000));
  await flush();
  assert.equal(probe.state, "in");
  // While the probe is out, everything else stays away.
  assert.equal(other.refusal?.reason, "paused");

  probe.pass!.done({ outcome: "ok" });
  await flush();
  assert.equal(gate.stats().consecutiveFailures, 0);
  await call(gate, "ok");
});

test("a failed probe doubles the pause for background work, up to the maximum", async () => {
  const { gate, advance } = harness();
  for (let i = 0; i < 3; i++) await call(gate, "failed");
  /** How long background work is asked to stay away. */
  const pause = async () => {
    const asked = track(gate.enter("background", 0));
    await flush();
    return asked.refusal?.reason === "paused" ? asked.refusal.retryInMs : null;
  };
  const pauses = [await pause()];
  for (let i = 0; i < 4; i++) {
    await advance(pauses.at(-1)!);
    const probe = track(gate.enter("background", 0));
    await flush();
    probe.pass!.done({ outcome: "failed" });
    pauses.push(await pause());
  }
  assert.deepEqual(pauses, [10_000, 20_000, 40_000, 40_000, 40_000]);

  // One answer and everything is back to normal, pause length included.
  await advance(40_000);
  await call(gate, "ok");
  for (let i = 0; i < 3; i++) await call(gate, "failed");
  assert.equal(await pause(), 10_000);
});

test("a visitor's call may be the next probe after the first pause, however long the outage", async () => {
  const { gate, advance } = harness();
  for (let i = 0; i < 3; i++) await call(gate, "failed");
  for (let i = 0; i < 4; i++) {
    await advance(9_999);
    const early = track(gate.enter("foreground", 0));
    await flush();
    assert.deepEqual(early.refusal, { reason: "paused", retryInMs: 1 });
    await advance(1);
    await call(gate, "failed");
    assert.equal(gate.stats().pausedForMs, 10_000);
  }
  // Background work still stays away for longer after the last failure.
  await advance(10_000);
  const background = track(gate.enter("background", 0));
  await flush();
  assert.deepEqual(background.refusal, { reason: "paused", retryInMs: 30_000 });

  // The visitor's probe is answered: everything resumes at once.
  await call(gate, "ok");
  const resumed = track(gate.enter("background", 0));
  await flush();
  assert.equal(resumed.state, "in");
});

test("any answer, even a refusal, resets the count of failures", async () => {
  const { gate } = harness();
  await call(gate, "failed");
  await call(gate, "failed");
  await call(gate, "answered");
  await call(gate, "failed");
  await call(gate, "failed");
  assert.equal(gate.stats().pausedForMs, null);
  assert.equal(gate.stats().consecutiveFailures, 2);
});

test("calls still out when the pause starts don't lengthen it, and a late answer ends it", async () => {
  const { gate } = harness({ maxConcurrent: 5 });
  const calls = [0, 1, 2, 3, 4].map(() => track(gate.enter("foreground", 0)));
  await flush();
  for (const c of calls.slice(0, 4)) c.pass!.done({ outcome: "failed" });
  assert.equal(gate.stats().pausedForMs, 10_000);
  assert.equal(gate.stats().consecutiveFailures, 4);

  calls[4].pass!.done({ outcome: "ok" });
  assert.equal(gate.stats().pausedForMs, null);
  await call(gate, "ok");
});

test("a probe that gives up waiting frees the probe seat", async () => {
  const { gate, advance } = harness({ maxConcurrent: 5 });
  const late1 = track(gate.enter("foreground", 0));
  const late2 = track(gate.enter("foreground", 0));
  await flush();
  for (let i = 0; i < 3; i++) await call(gate, "failed");
  await advance(10_000);
  // A straggler reports that the window is used up for a second...
  late1.pass!.done({ outcome: "failed", remaining: 0, resetInMs: 1_000 });
  const probe = track(gate.enter("foreground", 1_500));
  await flush();
  assert.equal(probe.state, "waiting");
  // ...then another one that it is closed for a minute: the probe can't make it.
  late2.pass!.done({ outcome: "failed", limited: true, resetInMs: 60_000 });
  await advance(1_501);
  assert.deepEqual(probe.refusal, { reason: "busy" });

  // The seat is free again: the next caller becomes the probe.
  const next = track(gate.enter("background", 120_000));
  await advance(58_499);
  assert.equal(next.state, "in");
  next.pass!.done({ outcome: "ok" });
  await call(gate, "ok");
});

test("a probe that never reports back doesn't lock the gate for ever", async () => {
  const { gate, advance } = harness();
  for (let i = 0; i < 3; i++) await call(gate, "failed");
  await advance(10_000);
  const lost = track(gate.enter("foreground", 0));
  await flush();
  assert.equal(lost.state, "in");

  await advance(59_999);
  const early = track(gate.enter("foreground", 0));
  await flush();
  assert.equal(early.refusal?.reason, "paused");

  await advance(1);
  const second = track(gate.enter("foreground", 0));
  await flush();
  assert.equal(second.state, "in");
  second.pass!.done({ outcome: "ok" });
  await call(gate, "ok");
});
