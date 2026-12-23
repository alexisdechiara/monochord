import "server-only";

import { inBackground } from "@/lib/background-work";
import { deleteListen, forgetListenBrainzUser, submitFeedback } from "@/lib/clients/listenbrainz";
import { getDb } from "@/lib/db";
import { createOutboxStore, type OutboxStore } from "@/lib/db/outbox-store";
import { getLbTokenForKeptActions } from "@/lib/lb-token";
import { removeFromHistory, requestHistoryRefresh, restoreInHistory } from "@/lib/listen-history";
import {
  nextRoundDelay,
  outboxKey,
  worthKeeping,
  type OutboxAction,
  type PendingAction,
} from "@/lib/outbox-core";
import { ownerUsername } from "@/lib/owner-name";
import { listenBrainzErrorKey, type ListenBrainzErrorKey } from "@/lib/upstream-error";
import { failureOf } from "@/lib/upstream-failure";

/**
 * Loves and deletions made while ListenBrainz isn't answering: kept in
 * the database, then sent by themselves once it answers. Rounds start
 * every minute, further apart (5 min at most) while they fail, and stop
 * at the first action that fails, so an outage costs ListenBrainz one
 * request per round.
 */

interface OutboxRuntime {
  timer: ReturnType<typeof setInterval> | null;
  round: Promise<void> | null;
  /** Rounds that failed in a row, and when the next one may start (unix ms). */
  failures: number;
  notBefore: number;
  /** The send in progress for each key: two about the same track never overlap. */
  turns: Map<string, Promise<unknown>>;
}
// On globalThis: the instrumentation hook and the route bundles load
// separate copies of this module.
const KEY = Symbol.for("monochord.outbox");
const g = globalThis as unknown as { [KEY]?: OutboxRuntime };
const rt: OutboxRuntime = (g[KEY] ??= {
  timer: null,
  round: null,
  failures: 0,
  notBefore: 0,
  turns: new Map(),
});

/** Null without a database: nothing is kept, a failure stays a failure. */
function store(): OutboxStore | null {
  const db = getDb();
  return db ? createOutboxStore(db.sqlite) : null;
}

/** One at a time per key, in the order they were asked: the last click wins. */
function inTurn<T>(key: string, fn: () => Promise<T>): Promise<T> {
  const before = rt.turns.get(key) ?? Promise.resolve();
  const mine = before.then(fn, fn);
  rt.turns.set(key, mine);
  const done = () => {
    if (rt.turns.get(key) === mine) rt.turns.delete(key);
  };
  mine.then(done, done);
  return mine;
}

async function send(token: string, action: OutboxAction): Promise<void> {
  if (action.kind === "feedback") {
    await submitFeedback(token, action.mbid, action.score, action.byMsid);
  } else {
    await deleteListen(token, action.msid, action.ts);
    // Again for a deletion that waited: its mark in the history lasts 48 h
    // from here, the time ListenBrainz takes to run it.
    await removeFromHistory({ ts: action.ts, msid: action.msid });
  }
}

export type Delivery =
  | { ok: true; kept?: undefined }
  /** Not sent, but kept: it leaves by itself. The reason is why it couldn't leave now. */
  | { ok: true; kept: ListenBrainzErrorKey }
  | { ok: false; upstream?: ListenBrainzErrorKey };

/**
 * Send a change the signed-in owner just made, or keep it for later when
 * ListenBrainz isn't answering. The caller has checked who is asking.
 */
export function deliver(owner: string, token: string, action: OutboxAction): Promise<Delivery> {
  const key = outboxKey(action);
  return inTurn(key, async (): Promise<Delivery> => {
    try {
      await send(token, action);
    } catch (err) {
      const reason = failureOf(err) ? listenBrainzErrorKey(err) : undefined;
      if (!reason || !worthKeeping(reason)) {
        console.error(`[outbox] ${action.kind} failed:`, err instanceof Error ? err.message : err);
        return { ok: false, upstream: reason };
      }
      try {
        const kept = store();
        if (!kept) return { ok: false, upstream: reason };
        kept.put(owner, action, reason);
      } catch (dbError) {
        console.error("[outbox] couldn't keep an action:", dbError);
        return { ok: false, upstream: reason };
      }
      // Gone from the site at once, as if ListenBrainz had taken it.
      if (action.kind === "delete") await removeFromHistory({ ts: action.ts, msid: action.msid });
      return { ok: true, kept: reason };
    }
    try {
      // An older action about the same thing no longer matters.
      store()?.removeKey(owner, key);
    } catch (dbError) {
      console.error("[outbox] couldn't drop a replaced action:", dbError);
    }
    // ListenBrainz answers: the others can leave too.
    rt.notBefore = 0;
    void sendPending();
    return { ok: true };
  });
}

/** What is waiting to be sent, oldest first. Never throws. */
export function pendingActions(owner: string = ownerUsername()): PendingAction[] {
  try {
    return (owner && store()?.list(owner)) || [];
  } catch (err) {
    console.error("[outbox] couldn't read the kept actions:", err);
    return [];
  }
}

/**
 * One round over what is waiting, one at a time. `asked`: the owner is
 * waiting for it, so it goes first and tries the refused ones again.
 */
export function sendPending({ asked = false } = {}): Promise<void> {
  const run = async () => {
    try {
      await round(asked);
    } catch (err) {
      console.error("[outbox] round stopped:", err);
    } finally {
      rt.round = null;
    }
  };
  rt.round ??= asked ? run() : inBackground(run);
  return rt.round;
}

async function round(retryRefused: boolean): Promise<void> {
  const owner = ownerUsername();
  const waiting = pendingActions(owner).filter((p) => retryRefused || !p.refused);
  const kept = store();
  if (waiting.length === 0 || !kept) return;
  const token = getLbTokenForKeptActions(owner);
  if (!token) return;
  let sent = 0;
  let failed = false;
  for (const { id, action } of waiting) {
    failed = await inTurn(outboxKey(action), async () => {
      // Cancelled, or replaced by a newer click while this round ran.
      if (!kept.get(owner, id)) return false;
      try {
        await send(token, action);
        kept.remove(id);
        sent += 1;
        return false;
      } catch (err) {
        const reason = listenBrainzErrorKey(err);
        const refused = !worthKeeping(reason);
        kept.failed(id, reason, refused);
        // A refusal is about this action only: the next one may pass.
        return !refused;
      }
    });
    if (failed) break;
  }
  rt.failures = failed ? rt.failures + 1 : 0;
  rt.notBefore = failed ? Date.now() + nextRoundDelay(rt.failures) : 0;
  if (sent > 0) {
    console.info(`[outbox] sent ${sent} kept action(s)`);
    forgetListenBrainzUser(owner);
    requestHistoryRefresh();
  }
}

/** Give up on a waiting action. A deleted listen comes back. */
export async function cancelPending(owner: string, id: number): Promise<boolean> {
  const kept = store();
  const pending = kept?.get(owner, id);
  if (!kept || !pending) return false;
  return inTurn(outboxKey(pending.action), async () => {
    // It may have left while this waited its turn.
    if (!kept.get(owner, id)) return false;
    kept.remove(id);
    const { action } = pending;
    if (action.kind === "delete") {
      await restoreInHistory({ ts: action.ts, msid: action.msid }, action.listen);
    }
    return true;
  });
}

const TICK_MS = 30_000;

/** Start the rounds (from `instrumentation.ts`). Idempotent. */
export function startOutbox(): void {
  if (rt.timer) return;
  rt.timer = setInterval(() => {
    if (Date.now() >= rt.notBefore) void sendPending();
  }, TICK_MS);
  rt.timer.unref?.();
}
