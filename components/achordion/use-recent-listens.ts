"use client";

import { useEffect, useRef, useState } from "react";
import type { Listen } from "@/lib/clients/listenbrainz";
import { useUpstreamPollReport } from "./upstream-details";

// Tightened from 25s → 15s. ListenBrainz ingestion adds ~10-20s of
// its own lag between scrobble submission and the listen being
// queryable via /user/<name>/listens, so the perceived freshness is
// roughly poll-interval + LB-lag. 15s keeps the visible delay under
// ~30s most of the time without piling on requests.
const POLL_INTERVAL_MS = 15_000;
/** Floor on extra polls fired by user interaction (focus,
 *  pointerdown, keydown) — keeps a click-heavy session from
 *  hammering /api/user/<name>/recent-listens. */
const INTERACTION_POLL_COOLDOWN_MS = 8_000;

/**
 * The owner's newest listens, kept fresh. Starts from `initialListens`
 * so there's no flash; thereafter polls the route handler and swaps the
 * list when the newest `listened_at` changes.
 *
 * Update strategy:
 *   - Immediate poll on mount so users who hit the page after a fresh
 *     scrobble don't sit on stale SSR for a full interval.
 *   - 15s background timer (paused while the document is hidden).
 *   - Interaction-driven catch-up polls on focus / pointerdown /
 *     keydown when the last fetch is older than the cooldown — the
 *     user touching the page is a strong signal to surface what's
 *     current.
 *   - Re-fetch on visibilitychange when the tab comes back.
 */
export function useRecentListens(
  username: string,
  initialListens: Listen[],
  /** Keep at most this many (the poll route returns more). */
  limit?: number,
) {
  const [listens, setListens] = useState<Listen[]>(initialListens);
  const latestTsRef = useRef<number | null>(initialListens[0]?.listened_at ?? null);
  // The owner is told when the list can't be refreshed (and why).
  const report = useUpstreamPollReport();

  useEffect(() => {
    let canceled = false;
    let timer: number | null = null;
    // Timestamp of the last poll fire. Lets the interaction handler
    // decide whether an extra fetch is worth it (vs. a noisy click
    // burst right after a scheduled tick).
    let lastPollAt = 0;

    async function poll() {
      if (canceled) return;
      if (typeof document !== "undefined" && document.hidden) return;
      lastPollAt = Date.now();
      try {
        const res = await fetch(
          `/api/user/${encodeURIComponent(username)}/recent-listens`,
          { cache: "no-store" },
        );
        if (!res.ok) {
          // 502 with a reason: ListenBrainz failed. Anything else (our
          // own rate limit, a proxy page) is not ListenBrainz's doing.
          if (res.status === 502) {
            const body = (await res.json().catch(() => null)) as { reason?: unknown } | null;
            if (!canceled && body?.reason !== undefined) report(body.reason);
          }
          return;
        }
        const data = (await res.json()) as {
          listens: Listen[];
          latestTs: number | null;
        };
        if (canceled) return;
        report(null);
        if (data.latestTs !== latestTsRef.current) {
          latestTsRef.current = data.latestTs;
          setListens(limit ? data.listens.slice(0, limit) : data.listens);
        }
      } catch {
        // Network blip — try again next tick.
      }
    }

    function start() {
      timer = window.setInterval(poll, POLL_INTERVAL_MS);
    }
    function stop() {
      if (timer !== null) {
        window.clearInterval(timer);
        timer = null;
      }
    }

    function onVisibility() {
      if (document.hidden) {
        stop();
      } else {
        // Catch-up fetch on tab refocus, then resume polling.
        void poll();
        if (timer === null) start();
      }
    }
    // Cheap "user is back" signal: focus / pointer / key activity
    // after a quiet stretch fires one extra poll so freshly-arrived
    // listens surface without waiting for the next interval. Cooldown
    // keeps a click-heavy session from hammering the route.
    function onInteraction() {
      if (canceled) return;
      if (typeof document !== "undefined" && document.hidden) return;
      if (Date.now() - lastPollAt < INTERACTION_POLL_COOLDOWN_MS) return;
      void poll();
    }

    // Fire once on mount — bridges the gap between SSR (which may be
    // edge-cached for up to an hour) and the first scheduled tick.
    void poll();
    start();
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("focus", onInteraction);
    document.addEventListener("pointerdown", onInteraction, { passive: true });
    document.addEventListener("keydown", onInteraction);

    return () => {
      canceled = true;
      stop();
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("focus", onInteraction);
      document.removeEventListener("pointerdown", onInteraction);
      document.removeEventListener("keydown", onInteraction);
    };
  }, [username, limit, report]);

  return [listens, setListens] as const;
}
