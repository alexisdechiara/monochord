/**
 * The answer of `GET /api/upstream-status`, shared by the route and the
 * components that read it. Pure and client-safe.
 */
import type { PendingActionView } from "./outbox-core.ts";
import {
  failureGroupKey,
  isDetailedFailure,
  type JournalEntry,
  type PublicFailure,
  type UpstreamStatusView,
} from "./upstream-journal.ts";

export interface UpstreamStatusPayload {
  /** The server's clock (unix ms): failure times are compared with it, not with the browser's. */
  now: number;
  listenbrainz: UpstreamStatusView;
  /** Changes waiting to be sent, oldest first. Only in the signed-in owner's answer. */
  pending?: PendingActionView[];
}

export const UPSTREAM_STATUS_PATH = "/api/upstream-status";

/** Reads the route's answer; null when it isn't one (old tab, proxy error page). */
export function parseUpstreamStatus(json: unknown): UpstreamStatusPayload | null {
  const payload = json as Partial<UpstreamStatusPayload> | null;
  const view = payload?.listenbrainz;
  if (
    typeof payload?.now !== "number" ||
    !view ||
    typeof view.state !== "string" ||
    !Array.isArray(view.failures) ||
    (payload.pending !== undefined && !Array.isArray(payload.pending))
  ) {
    return null;
  }
  return payload as UpstreamStatusPayload;
}

/** Everything that failed for the same reason (`failureGroupKey`). */
export interface FailureGroup {
  kind: PublicFailure["kind"];
  status: number | null;
  /** Times it happened, all calls together. */
  count: number;
  /** The latest one (unix ms). */
  at: number;
  /** The technical lines, one per call that failed; empty in a visitor's view. */
  calls: JournalEntry[];
}

/**
 * One outage fails a dozen different calls for the same reason: say the
 * reason once, latest first, with the calls listed under it.
 */
export function groupFailures(failures: UpstreamStatusView["failures"]): FailureGroup[] {
  const groups = new Map<string, FailureGroup>();
  for (const f of failures) {
    const key = failureGroupKey(f);
    let group = groups.get(key);
    if (!group) groups.set(key, (group = { kind: f.kind, status: f.status, count: 0, at: 0, calls: [] }));
    group.status ??= f.status;
    group.count += f.count;
    group.at = Math.max(group.at, f.at);
    if (isDetailedFailure(f)) group.calls.push(f);
  }
  for (const group of groups.values()) group.calls.sort((a, b) => b.at - a.at);
  return [...groups.values()].sort((a, b) => b.at - a.at);
}

/**
 * The status as plain text, for the owner's "Copy the details": what
 * one pastes into an issue or a chat when asking for help. Technical
 * and in English on purpose, like the lines it carries. Entries
 * without the technical fields (a visitor's view) are skipped.
 */
export function statusAsText(payload: UpstreamStatusPayload): string {
  const iso = (ms: number) => new Date(ms).toISOString();
  const view = payload.listenbrainz;
  const lines = [
    `ListenBrainz: ${view.state} (checked ${iso(payload.now)})`,
    `last good answer: ${view.lastSuccessAt === null ? "none since the server started" : iso(view.lastSuccessAt)}`,
  ];
  if (view.skipped > 0) lines.push(`calls not sent while paused: ${view.skipped}`);
  for (const f of view.failures) {
    if (!isDetailedFailure(f)) continue;
    const what = [f.kind, f.status === null ? null : `HTTP ${f.status}`, f.code].filter(Boolean).join(" ");
    lines.push(
      "",
      `${iso(f.at)}  x${f.count}  ${f.endpoint}  (${what}; attempts: ${f.attempts})`,
      f.detail,
    );
  }
  return lines.join("\n");
}
