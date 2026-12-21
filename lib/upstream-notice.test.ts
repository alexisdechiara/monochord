// Run with: npm run test:unit   (node --test, native TypeScript)
import test from "node:test";
import assert from "node:assert/strict";
import {
  NO_NOTICE,
  NOTICE_COOLDOWN_MS,
  RECOVERY_NEWS_MS,
  noteProblem,
  noteRecovery,
  parseNoticeMemory,
  reasonOfStatus,
} from "./upstream-notice.ts";
import type { PublicFailure } from "./upstream-journal.ts";

const failure = (kind: PublicFailure["kind"], at: number): PublicFailure => ({
  kind,
  status: null,
  at,
  firstAt: at,
  count: 1,
});

test("a status that is fine has no reason", () => {
  assert.equal(reasonOfStatus({ state: "ok", failures: [failure("timeout", 5)] }), null);
});

test("the reason is the latest failure's, whatever the order of the list", () => {
  const failures = [failure("server", 10), failure("network", 30), failure("timeout", 20)];
  assert.equal(reasonOfStatus({ state: "down", failures }), "unreachable");
  assert.equal(reasonOfStatus({ state: "unstable", failures: [...failures].reverse() }), "unreachable");
});

test("a refused request is never the reason the service looks down", () => {
  const failures = [failure("rejected", 99), failure("invalid", 10)];
  assert.equal(reasonOfStatus({ state: "down", failures }), "invalid");
  assert.equal(reasonOfStatus({ state: "down", failures: [failure("rejected", 99)] }), null);
});

test("a problem is announced once per cooldown", () => {
  const first = noteProblem(NO_NOTICE, 1_000);
  assert.equal(first.notify, true);
  assert.deepEqual(first.memory, { problemAt: 1_000, awaitingRecovery: true });

  const again = noteProblem(first.memory, 1_000 + NOTICE_COOLDOWN_MS - 1);
  assert.equal(again.notify, false);
  assert.equal(again.memory, first.memory);

  const later = noteProblem(first.memory, 1_000 + NOTICE_COOLDOWN_MS);
  assert.equal(later.notify, true);
  assert.equal(later.memory.problemAt, 1_000 + NOTICE_COOLDOWN_MS);
});

test("an action's failure is always announced", () => {
  const first = noteProblem(NO_NOTICE, 1_000);
  const forced = noteProblem(first.memory, 2_000, { force: true });
  assert.equal(forced.notify, true);
  assert.equal(forced.memory.problemAt, 2_000);
});

test("a recovery is only announced to someone who was told about the problem", () => {
  assert.equal(noteRecovery(NO_NOTICE, 5_000).notify, false);

  const told = noteProblem(NO_NOTICE, 1_000).memory;
  const back = noteRecovery(told, 61_000);
  assert.equal(back.notify, true);
  assert.equal(back.memory.awaitingRecovery, false);
  // Said once.
  assert.equal(noteRecovery(back.memory, 62_000).notify, false);
});

test("a problem during the cooldown after a recovery stays quiet, and so does its recovery", () => {
  const told = noteProblem(NO_NOTICE, 0).memory;
  const back = noteRecovery(told, 60_000).memory;
  const flap = noteProblem(back, 120_000);
  assert.equal(flap.notify, false);
  assert.equal(noteRecovery(flap.memory, 180_000).notify, false);
});

test("a recovery long after the problem is no longer news", () => {
  const told = noteProblem(NO_NOTICE, 0).memory;
  const late = noteRecovery(told, RECOVERY_NEWS_MS);
  assert.equal(late.notify, false);
  assert.equal(late.memory.awaitingRecovery, false);
});

test("the stored memory is read defensively", () => {
  assert.deepEqual(parseNoticeMemory(null), NO_NOTICE);
  assert.deepEqual(parseNoticeMemory("not json"), NO_NOTICE);
  assert.deepEqual(parseNoticeMemory("null"), NO_NOTICE);
  assert.deepEqual(parseNoticeMemory('{"problemAt":"soon","awaitingRecovery":true}'), NO_NOTICE);
  assert.deepEqual(parseNoticeMemory('{"problemAt":42,"awaitingRecovery":true}'), {
    problemAt: 42,
    awaitingRecovery: true,
  });
  assert.deepEqual(parseNoticeMemory('{"problemAt":42}'), { problemAt: 42, awaitingRecovery: false });
});
