"use client";

import { useEffect, useRef, useState } from "react";
import { useSession } from "next-auth/react";
import type { Listen } from "@/lib/clients/listenbrainz";
import { ScrobbleList } from "./scrobble-list";
import { TrackActionsMenu } from "./track-actions-menu";
import { listenRowKey, listenTrackRef } from "@/lib/listen-ref";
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
 * Recent listens that auto-update as new scrobbles arrive. Initial
 * render uses the server-fetched data so there's no flash; thereafter
 * we poll the route handler and swap the list when the newest
 * `listened_at` changes.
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
 *
 * For signed-in viewers we also slot a `<TrackActionsMenu>` (⋮) into
 * each row's right edge. We use `useSession()` rather than threading
 * a `viewer` prop from the server so the parent page (`/user/[name]`)
 * can stay edge-cacheable — calling `auth()` server-side would
 * dynamic-render every variant.
 */
export function LiveScrobbleList({
  username,
  initialListens,
  limit,
  bare,
}: {
  username: string;
  initialListens: Listen[];
  /** Show at most this many rows (the poll route returns more). */
  limit?: number;
  bare?: boolean;
}) {
  const [listens, setListens] = useState<Listen[]>(initialListens);
  const [hidden, setHidden] = useState<Set<string>>(() => new Set());
  const latestTsRef = useRef<number | null>(initialListens[0]?.listened_at ?? null);

  const { data: session } = useSession();
  // Owner-only: visitors (and the server render) get no write controls.
  const viewerName = session?.user?.isOwner ? session.user.mbUsername : null;
  const viewer = viewerName ? { mbUsername: viewerName } : null;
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

  return (
    <ScrobbleList bare={bare}
      listens={hidden.size ? listens.filter((l) => !hidden.has(listenRowKey(l))) : listens}
      renderTrailing={(listen) =>
        viewer ? (
          <TrackActionsMenu
            track={listenTrackRef(listen, username)}
            viewer={viewer}
            // Hidden rows stay hidden across poll ticks during the undo window.
            onHide={() => setHidden((prev) => new Set(prev).add(listenRowKey(listen)))}
            onRestore={() =>
              setHidden((prev) => {
                const next = new Set(prev);
                next.delete(listenRowKey(listen));
                return next;
              })
            }
          />
        ) : null
      }
    />
  );
}
