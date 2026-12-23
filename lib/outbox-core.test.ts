// Run with: npm run test:unit   (node --test, native TypeScript)
import assert from "node:assert/strict";
import { test } from "node:test";

import {
  nextRoundDelay,
  outboxKey,
  pendingActionView,
  withPendingLoves,
  worthKeeping,
  type OutboxAction,
  type PendingAction,
} from "./outbox-core.ts";

const feedback = (mbid: string, score: 0 | 1 | -1): OutboxAction => ({
  kind: "feedback",
  mbid,
  score,
  track: "Song",
  artist: "Pomme",
});
const pending = (id: number, action: OutboxAction, refused = false): PendingAction => ({
  id,
  action,
  createdAt: 1_000,
  reason: "timeout",
  refused,
});

test("a love and an unlove of one recording share a key, a deletion has its own", () => {
  assert.equal(outboxKey(feedback("AB", 1)), outboxKey(feedback("ab", 0)));
  assert.notEqual(outboxKey(feedback("ab", 1)), outboxKey(feedback("cd", 1)));
  assert.equal(outboxKey({ kind: "delete", ts: 5, msid: "AB", listen: null }), "delete:5:ab");
});

test("only a refusal isn't worth sending again", () => {
  for (const reason of ["rateLimited", "unavailable", "unreachable", "timeout", "invalid"] as const) {
    assert.equal(worthKeeping(reason), true, reason);
  }
  assert.equal(worthKeeping("rejected"), false);
});

test("rounds get further apart, five minutes at most", () => {
  assert.deepEqual([1, 2, 3, 4, 50].map(nextRoundDelay), [60_000, 120_000, 240_000, 300_000, 300_000]);
});

test("kept loves show as if ListenBrainz had them, refused ones don't", () => {
  const loved = withPendingLoves(
    ["a", "b"],
    [
      pending(1, feedback("c", 1)),
      pending(2, feedback("a", 0)),
      pending(3, feedback("d", 1), true),
      pending(4, { kind: "delete", ts: 1, msid: "b", listen: null }),
    ],
  );
  assert.deepEqual([...loved].sort(), ["b", "c"]);
});

test("pendingActionView says what each action does", () => {
  assert.equal(pendingActionView(pending(1, feedback("a", 1))).what, "love");
  assert.equal(pendingActionView(pending(1, feedback("a", 0))).what, "unlove");
  const view = pendingActionView(pending(2, { kind: "delete", ts: 7, msid: "m", listen: null }));
  assert.deepEqual([view.what, view.listenedAt, view.msid, view.track], ["delete", 7, "m", null]);
});

test("a love without an MBID is known by its MSID", () => {
  const action: OutboxAction = { kind: "feedback", mbid: "m1", byMsid: true, score: 0, track: "Song", artist: "Pomme" };
  const view = pendingActionView(pending(1, action));
  assert.equal(view.mbid, null);
  assert.equal(view.msid, "m1");
  assert.deepEqual([...withPendingLoves(["m1"], [pending(1, action)])], []);
});
