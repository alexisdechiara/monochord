/**
 * The `pending_actions` table. Pure database code (no `server-only`) so
 * it can be unit-tested on an in-memory database.
 */
import { outboxKey, type OutboxAction, type PendingAction } from "../outbox-core.ts";
import type { ListenBrainzErrorKey } from "../upstream-error.ts";
import type { Sqlite } from "./open.ts";

interface Row {
  id: number;
  action: string;
  created_at: number;
  reason: string;
  refused: number;
}

const toPending = (row: Row): PendingAction => ({
  id: row.id,
  action: JSON.parse(row.action) as OutboxAction,
  createdAt: row.created_at,
  reason: row.reason as ListenBrainzErrorKey,
  refused: row.refused === 1,
});

export interface OutboxStore {
  /** Keep an action, in place of an earlier one about the same thing. */
  put(owner: string, action: OutboxAction, reason: ListenBrainzErrorKey, now?: number): void;
  /** Oldest first. */
  list(owner: string): PendingAction[];
  get(owner: string, id: number): PendingAction | null;
  /** Another try failed. */
  failed(id: number, reason: ListenBrainzErrorKey, refused: boolean): void;
  remove(id: number): void;
  removeKey(owner: string, key: string): void;
}

export function createOutboxStore(db: Sqlite): OutboxStore {
  // REPLACE drops the old row: the new one gets a new id, so a try that
  // started with the old id can't erase the newer action.
  const put = db.prepare(
    "INSERT OR REPLACE INTO pending_actions (owner, key, action, created_at, reason) VALUES (?, ?, ?, ?, ?)",
  );
  const list = db.prepare<[string], Row>("SELECT * FROM pending_actions WHERE owner = ? ORDER BY id");
  const get = db.prepare<[string, number], Row>("SELECT * FROM pending_actions WHERE owner = ? AND id = ?");
  const failed = db.prepare("UPDATE pending_actions SET reason = ?, refused = ? WHERE id = ?");
  const remove = db.prepare("DELETE FROM pending_actions WHERE id = ?");
  const removeKey = db.prepare("DELETE FROM pending_actions WHERE owner = ? AND key = ?");
  const name = (owner: string) => owner.toLowerCase();
  return {
    put(owner, action, reason, now = Date.now()) {
      put.run(name(owner), outboxKey(action), JSON.stringify(action), now, reason);
    },
    list: (owner) => list.all(name(owner)).map(toPending),
    get(owner, id) {
      const row = get.get(name(owner), id);
      return row ? toPending(row) : null;
    },
    failed: (id, reason, refused) => void failed.run(reason, refused ? 1 : 0, id),
    remove: (id) => void remove.run(id),
    removeKey: (owner, key) => void removeKey.run(name(owner), key),
  };
}
