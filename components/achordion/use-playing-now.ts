"use client";

import { useEffect, useRef, useState } from "react";
import type { PlayingNowListen } from "@/lib/clients/listenbrainz";
import { useUpstreamPollReport } from "./upstream-details";

// Adaptive polling: when the user is actively on-air, run fast (track
// changes feel snappy on the pill). When they're idle / not playing,
// back off to a slower heartbeat — there's nothing to update until
// something actually starts. The 5 s server memo on /api/user/<name>/playing-now
// collapses concurrent polls from multiple viewers, so the upstream
// call rate stays roughly flat as viewer count scales.
//
// Idle is 20s rather than something heavier so first-play detection
// has a bounded floor; an interaction-driven poll (focus, pointerdown,
// keydown — see below) further trims the perceived lag for users who
// touch the page right after starting playback.
const POLL_INTERVAL_ACTIVE_MS = 10_000;
const POLL_INTERVAL_IDLE_MS = 20_000;
/** Floor on extra polls fired by user interaction — keeps a busy
 *  pointer / typing loop from hammering the endpoint. */
const INTERACTION_POLL_COOLDOWN_MS = 10_000;

/**
 * Polls `/api/user/<name>/playing-now` and returns the track the owner
 * is playing (or null). `unavailable` is true while ListenBrainz
 * doesn't answer; the last known track is kept meanwhile, and the
 * owner gets a notification with the reason.
 */
export function usePlayingNow(
  username: string,
  initialListen: PlayingNowListen | null,
): {
  listen: PlayingNowListen | null;
  unavailable: boolean;
  /** The track that played before the current state, and when it stopped (unix s). */
  ended: { listen: PlayingNowListen; at: number } | null;
} {
  const [listen, setListen] = useState<PlayingNowListen | null>(initialListen);
  const [ended, setEnded] = useState<{ listen: PlayingNowListen; at: number } | null>(null);
  const currentRef = useRef<PlayingNowListen | null>(initialListen);
  const [unavailable, setUnavailable] = useState(false);
  const lastTrackKeyRef = useRef<string | null>(keyOf(initialListen));
  const report = useUpstreamPollReport();

  useEffect(() => {
    let canceled = false;
    let timer: number | null = null;
    // Track which cadence the timer is currently running at so we can
    // skip pointless restarts when the listen state stays the same.
    let currentInterval = 0;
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
          `/api/user/${encodeURIComponent(username)}/playing-now`,
          { cache: "no-store" },
        );
        if (!res.ok) return;
        const data = (await res.json()) as {
          listen: PlayingNowListen | null;
          unavailable?: boolean;
          reason?: unknown;
        };
        if (canceled) return;
        // ListenBrainz blip: keep what's shown, flag it, try again next tick.
        setUnavailable(!!data.unavailable);
        if (data.unavailable) {
          report(data.reason ?? "unreachable");
          return;
        }
        report(null);
        const newKey = keyOf(data.listen);
        if (newKey !== lastTrackKeyRef.current) {
          lastTrackKeyRef.current = newKey;
          const previous = currentRef.current;
          if (previous) setEnded({ listen: previous, at: Math.floor(Date.now() / 1000) });
          currentRef.current = data.listen;
          setListen(data.listen);
        }
        // Speed up while the user's actively playing something, slow
        // down when they're not. Switch the interval whenever the
        // active/idle state flips so we don't churn timers on every
        // tick.
        const desired = data.listen
          ? POLL_INTERVAL_ACTIVE_MS
          : POLL_INTERVAL_IDLE_MS;
        if (desired !== currentInterval) {
          stop();
          start(desired);
        }
      } catch {
        // swallow — try again next tick.
      }
    }

    function start(intervalMs: number) {
      currentInterval = intervalMs;
      timer = window.setInterval(poll, intervalMs);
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
        void poll();
        if (timer === null) {
          // Restart at the cadence appropriate to the last-known
          // state — saves one fast tick when resuming from background
          // and the user is already idle.
          start(
            lastTrackKeyRef.current
              ? POLL_INTERVAL_ACTIVE_MS
              : POLL_INTERVAL_IDLE_MS,
          );
        }
      }
    }
    // Cheap "user is back" signal: if they focus the window or
    // touch the page after a quiet stretch, fire one extra poll so
    // first-play detection doesn't have to wait for the next idle
    // tick. Cooldown keeps a click-heavy session from hammering
    // the endpoint.
    function onInteraction() {
      if (canceled) return;
      if (typeof document !== "undefined" && document.hidden) return;
      if (Date.now() - lastPollAt < INTERACTION_POLL_COOLDOWN_MS) return;
      void poll();
    }

    void poll();
    // Seed the timer at the cadence implied by the initial state —
    // the first poll() above will adjust if the live answer disagrees.
    start(
      lastTrackKeyRef.current
        ? POLL_INTERVAL_ACTIVE_MS
        : POLL_INTERVAL_IDLE_MS,
    );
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
  }, [username, report]);

  return { listen, unavailable, ended };
}

function keyOf(listen: PlayingNowListen | null): string | null {
  if (!listen) return null;
  const m = listen.track_metadata;
  return `${m.track_name}|${m.artist_name}`;
}
