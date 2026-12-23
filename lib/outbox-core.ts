/**
 * Changes the owner made while ListenBrainz wasn't answering, kept until
 * it does (`lib/outbox.ts` sends them, `lib/db/outbox-store.ts` stores
 * them). The rules, pure and client-safe.
 *
 * Only what can be sent twice without harm is kept: a love / unlove and
 * a deletion. After a timeout nobody knows whether the first one went
 * through. A correction isn't (it sends a new listen, then deletes one).
 */
import type { StoredListen } from "./listen-history-core.ts";
import type { ListenBrainzErrorKey } from "./upstream-error.ts";

export type OutboxAction =
  | {
      kind: "feedback";
      /** The recording's MBID, or its MSID with `byMsid`. */
      mbid: string;
      /** Set for a track ListenBrainz never linked to MusicBrainz. */
      byMsid?: true;
      score: 0 | 1 | -1;
      /** Names to show, when known. */
      track: string | null;
      artist: string | null;
    }
  | {
      kind: "delete";
      ts: number;
      msid: string;
      /** The listen as it was, to show it and to put it back on "cancel". */
      listen: StoredListen | null;
    };

export interface PendingAction {
  /** Changes when a newer action takes the place of this one. */
  id: number;
  action: OutboxAction;
  /** When the owner did it, unix ms. */
  createdAt: number;
  /** Why the last try failed. */
  reason: ListenBrainzErrorKey;
  /** ListenBrainz said no: not sent again unless the owner asks. */
  refused: boolean;
}

/** What an action is about. A newer one about the same thing replaces it. */
export function outboxKey(action: OutboxAction): string {
  return action.kind === "feedback"
    ? `feedback:${action.mbid.toLowerCase()}`
    : `delete:${action.ts}:${action.msid.toLowerCase()}`;
}

/** Worth sending again later: everything but a refusal (HTTP 4xx). */
export function worthKeeping(reason: ListenBrainzErrorKey): boolean {
  return reason !== "rejected";
}

const FIRST_DELAY_MS = 60_000;
const MAX_DELAY_MS = 5 * 60_000;

/** The wait before the next round, after `failures` rounds in a row that failed. */
export function nextRoundDelay(failures: number): number {
  return Math.min(FIRST_DELAY_MS * 2 ** Math.max(0, failures - 1), MAX_DELAY_MS);
}

/** The loved recordings as the owner left them, kept actions included. */
export function withPendingLoves(loved: Iterable<string>, pending: readonly PendingAction[]): Set<string> {
  const out = new Set(loved);
  for (const { action, refused } of pending) {
    if (action.kind !== "feedback" || refused) continue;
    if (action.score === 1) out.add(action.mbid);
    else out.delete(action.mbid);
  }
  return out;
}

/** One line of the "waiting" list in the status dialog (owner only). */
export interface PendingActionView {
  id: number;
  what: "love" | "unlove" | "delete";
  track: string | null;
  artist: string | null;
  mbid: string | null;
  /** With `listenedAt`, names the deleted listen; for a love, stands in for a missing MBID. */
  msid: string | null;
  /** The listen's time (unix seconds), for a deletion. */
  listenedAt: number | null;
  createdAt: number;
  refused: boolean;
}

export function pendingActionView({ id, action, createdAt, refused }: PendingAction): PendingActionView {
  if (action.kind === "feedback") {
    const { mbid: recording, byMsid, score, track, artist } = action;
    const mbid = byMsid ? null : recording;
    const msid = byMsid ? recording : null;
    return { id, what: score === 1 ? "love" : "unlove", track, artist, mbid, msid, listenedAt: null, createdAt, refused };
  }
  const { listen, ts, msid } = action;
  return {
    id,
    what: "delete",
    track: listen?.track ?? null,
    artist: listen?.artist ?? null,
    mbid: listen?.recordingMbid ?? null,
    msid,
    listenedAt: ts,
    createdAt,
    refused,
  };
}
