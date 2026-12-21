/**
 * When the interface speaks up about ListenBrainz, and with which
 * reason. The rules, kept out of the components so they can be tested:
 *
 * - a problem is announced at most once per `NOTICE_COOLDOWN_MS`, so a
 *   poll failing every 10 s is one notification, not sixty;
 * - "it answers again" is only said to someone who was told it didn't;
 * - an action the owner just made always gets its answer (`force`).
 *
 * Pure and client-safe.
 */
import { reasonForKind, type ListenBrainzErrorKey } from "./upstream-error.ts";
import type { UpstreamStatusView } from "./upstream-journal.ts";

/** A reason, or "several things at once". */
export type UpstreamReason = ListenBrainzErrorKey | "mixed";

/**
 * What a status says is wrong now: the reason of its latest failure.
 * Null when nothing is wrong. Requests ListenBrainz refused don't
 * count: the service is up, they are listed and nothing more.
 */
export function reasonOfStatus(
  view: Pick<UpstreamStatusView, "state" | "failures">,
): ListenBrainzErrorKey | null {
  if (view.state === "ok") return null;
  let newest: { kind: UpstreamStatusView["failures"][number]["kind"]; at: number } | null = null;
  for (const f of view.failures) {
    if (f.kind === "rejected") continue;
    if (!newest || f.at > newest.at) newest = f;
  }
  return newest ? reasonForKind(newest.kind) : null;
}

export interface NoticeMemory {
  /** When a problem was last announced (unix ms). */
  problemAt: number | null;
  /** True from an announced problem until its recovery is announced. */
  awaitingRecovery: boolean;
}

export const NO_NOTICE: NoticeMemory = { problemAt: null, awaitingRecovery: false };

/** A problem is not announced twice within this. */
export const NOTICE_COOLDOWN_MS = 10 * 60_000;
/** A recovery this long after the problem is no longer news. */
export const RECOVERY_NEWS_MS = 60 * 60_000;

export function noteProblem(
  memory: NoticeMemory,
  now: number,
  opts: { force?: boolean } = {},
): { notify: boolean; memory: NoticeMemory } {
  const recent = memory.problemAt !== null && now - memory.problemAt < NOTICE_COOLDOWN_MS;
  if (recent && !opts.force) return { notify: false, memory };
  return { notify: true, memory: { problemAt: now, awaitingRecovery: true } };
}

export function noteRecovery(
  memory: NoticeMemory,
  now: number,
): { notify: boolean; memory: NoticeMemory } {
  if (!memory.awaitingRecovery) return { notify: false, memory };
  const stillNews = memory.problemAt !== null && now - memory.problemAt < RECOVERY_NEWS_MS;
  return { notify: stillNews, memory: { ...memory, awaitingRecovery: false } };
}

/** The memory as kept in `sessionStorage`; anything unreadable is "nothing said yet". */
export function parseNoticeMemory(raw: string | null | undefined): NoticeMemory {
  if (!raw) return NO_NOTICE;
  try {
    const parsed = JSON.parse(raw) as Partial<NoticeMemory> | null;
    const problemAt =
      typeof parsed?.problemAt === "number" && Number.isFinite(parsed.problemAt) ? parsed.problemAt : null;
    return { problemAt, awaitingRecovery: problemAt !== null && parsed?.awaitingRecovery === true };
  } catch {
    return NO_NOTICE;
  }
}
