"use client";

import { useCallback, useEffect, useMemo, useRef, useSyncExternalStore } from "react";
import { toast } from "sonner";
import { useSession } from "next-auth/react";
import { useTranslations } from "next-intl";
import { isListenBrainzErrorKey } from "@/lib/upstream-error";
import {
  NO_NOTICE,
  noteProblem,
  noteRecovery,
  parseNoticeMemory,
  type NoticeMemory,
  type UpstreamReason,
} from "@/lib/upstream-notice";
import {
  UPSTREAM_STATUS_PATH,
  parseUpstreamStatus,
  type UpstreamStatusPayload,
} from "@/lib/upstream-status-payload";

/**
 * What ties together everything that says "ListenBrainz has a problem":
 *
 * - one "See more" dialog for the whole app (`<UpstreamStatusDialog>`),
 *   opened from the page banner, a notification or the error page;
 * - the notifications themselves (`useUpstreamToasts`), which follow
 *   the rules of `lib/upstream-notice.ts` (once per cooldown, quiet
 *   while the page banner already says it);
 * - reading `/api/upstream-status`.
 *
 * The state lives at module level: any island can open the dialog
 * without a provider around it.
 */

// ─── The dialog ─────────────────────────────────────────────────────

let detailsOpen = false;
const listeners = new Set<() => void>();

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function setUpstreamDetailsOpen(next: boolean): void {
  if (detailsOpen === next) return;
  detailsOpen = next;
  for (const listener of listeners) listener();
}

export function openUpstreamDetails(): void {
  setUpstreamDetailsOpen(true);
}

export function useUpstreamDetailsOpen(): boolean {
  return useSyncExternalStore(
    subscribe,
    () => detailsOpen,
    () => false,
  );
}

// ─── The status route ───────────────────────────────────────────────

export async function fetchUpstreamStatus(signal?: AbortSignal): Promise<UpstreamStatusPayload> {
  // Ahead of the picture lookups in the browser's queue: without HTTP/2
  // a browser opens six connections per site, and a page full of
  // artists keeps them all busy for a while.
  const res = await fetch(UPSTREAM_STATUS_PATH, { cache: "no-store", priority: "high", signal });
  if (!res.ok) throw new Error(`upstream status: HTTP ${res.status}`);
  const payload = parseUpstreamStatus(await res.json());
  if (!payload) throw new Error("upstream status: unreadable answer");
  return payload;
}

// ─── Notifications ──────────────────────────────────────────────────

// The page banner (`<StatErrorScope>`) already names the problem: no
// notification repeats it while one is on screen.
let bannersShown = 0;

/** Call from the banner's effect; returns its cleanup. */
export function upstreamBannerShown(): () => void {
  bannersShown += 1;
  return () => {
    bannersShown -= 1;
  };
}

// What was already said, kept for the tab's session so a full reload
// doesn't repeat it.
const STORAGE_KEY = "monochord.upstream-notice";
let memory: NoticeMemory | null = null;

function readMemory(): NoticeMemory {
  if (memory) return memory;
  try {
    memory = parseNoticeMemory(window.sessionStorage.getItem(STORAGE_KEY));
  } catch {
    memory = NO_NOTICE; // No sessionStorage (private mode): remember in memory only.
  }
  return memory;
}

function writeMemory(next: NoticeMemory): void {
  if (next === memory) return;
  memory = next;
  try {
    window.sessionStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  } catch {
    /* same */
  }
}

const PROBLEM_TOAST = "upstream-listenbrainz";
const RECOVERY_TOAST = "upstream-listenbrainz-back";
const PROBLEM_MS = 12_000;

export interface UpstreamToasts {
  /** Something on screen couldn't be refreshed. Follows the cooldown; quiet under a banner. */
  problem(reason: UpstreamReason): void;
  /** A change the owner just made didn't go through: always said. */
  actionFailed(reason: UpstreamReason): void;
  /** ListenBrainz isn't answering, so the change is kept and leaves later: always said. */
  actionKept(reason: UpstreamReason): void;
  /** ListenBrainz refused a change it was sent later. Follows the cooldown. */
  keptRefused(): void;
  /** A call just worked: says so if a problem was announced. */
  recovered(): void;
}

/** Notifications about ListenBrainz, each with "See more" opening the dialog. */
export function useUpstreamToasts(): UpstreamToasts {
  const t = useTranslations("Upstream");
  return useMemo<UpstreamToasts>(() => {
    const show = (reason: UpstreamReason, description: string) => {
      toast.dismiss(RECOVERY_TOAST);
      toast.error(t(`reasons.${reason}.title`), {
        id: PROBLEM_TOAST,
        description,
        duration: PROBLEM_MS,
        action: { label: t("seeMore"), onClick: openUpstreamDetails },
      });
    };
    return {
      problem(reason) {
        if (bannersShown > 0) return;
        const next = noteProblem(readMemory(), Date.now());
        if (!next.notify) return;
        writeMemory(next.memory);
        show(reason, t("toast.stale"));
      },
      actionFailed(reason) {
        writeMemory(noteProblem(readMemory(), Date.now(), { force: true }).memory);
        show(reason, t("toast.actionFailed"));
      },
      actionKept(reason) {
        writeMemory(noteProblem(readMemory(), Date.now(), { force: true }).memory);
        toast.dismiss(RECOVERY_TOAST);
        // Not an error: nothing is lost and there is nothing to do.
        toast(t("toast.actionKept"), {
          id: PROBLEM_TOAST,
          description: t(`toast.keptBecause`, { reason: t(`reasons.${reason}.title`) }),
          duration: PROBLEM_MS,
          action: { label: t("seeMore"), onClick: openUpstreamDetails },
        });
      },
      keptRefused() {
        const next = noteProblem(readMemory(), Date.now());
        if (!next.notify) return;
        writeMemory(next.memory);
        show("rejected", t("toast.keptRefused"));
      },
      recovered() {
        const next = noteRecovery(readMemory(), Date.now());
        writeMemory(next.memory);
        if (!next.notify) return;
        toast.dismiss(PROBLEM_TOAST);
        toast.success(t("toast.recovered"), { id: RECOVERY_TOAST, duration: 5_000 });
      },
    };
  }, [t]);
}

/**
 * For the islands that poll ListenBrainz through our own routes (now
 * playing, latest listens): tell the owner when a poll fails and when
 * it works again. Visitors get nothing from here; the page shows them
 * what is missing.
 *
 * Call it with the `reason` the route sent (checked here), or with
 * `null` when the poll got its answer. The function never changes, so
 * a long-lived polling effect can call it without restarting.
 */
export function useUpstreamPollReport(): (reason: unknown | null) => void {
  const { data: session } = useSession();
  const isOwner = !!session?.user?.isOwner;
  const toasts = useUpstreamToasts();
  const latest = useRef({ isOwner, toasts });
  useEffect(() => {
    latest.current = { isOwner, toasts };
  }, [isOwner, toasts]);
  return useCallback((reason) => {
    const now = latest.current;
    if (!now.isOwner) return;
    if (reason === null) now.toasts.recovered();
    else now.toasts.problem(isListenBrainzErrorKey(reason) ? reason : "unreachable");
  }, []);
}
