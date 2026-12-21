/**
 * The door every call to one upstream host goes through. Three rules,
 * all about being a client the service can live with:
 *
 * 1. **A few calls at a time.** At most `maxConcurrent` HTTP calls are
 *    in flight; the rest wait, calls made for a visitor ("foreground")
 *    before background work, and background calls start at least
 *    `backgroundSpacingMs` apart. A page that needs fifteen answers no
 *    longer opens fifteen connections at once.
 * 2. **The service's own rate limit.** ListenBrainz says how many calls
 *    are left (`X-RateLimit-Remaining`) and when the window reopens
 *    (`X-RateLimit-Reset-In`). Once it says zero, or answers 429, nothing
 *    is sent until then: a visitor's call waits a moment if the wait is
 *    short, otherwise it is refused at once.
 * 3. **A pause when it is down.** After `breakerThreshold` failed calls
 *    in a row the service is left alone for `breakerOpenMs`; calls are
 *    refused at once (callers fall back to what they have stored). Then
 *    one call is let through as a probe: if it is answered everything
 *    resumes, if not the pause starts again. It doubles each time for
 *    background work, up to `breakerMaxMs`; a visitor's call may be the
 *    next probe after `breakerOpenMs`, so "Retry" on a page means
 *    something and the end of an outage is noticed quickly. One call at
 *    a time: no retry loop ever hammers a service that is struggling.
 *
 * Pure (clock and timers are injectable), unit-tested.
 */
import type { Lane } from "./rate-queue.ts";

export interface GateOptions {
  maxConcurrent: number;
  backgroundSpacingMs: number;
  maxWaiting: Record<Lane, number>;
  breakerThreshold: number;
  /** Pause before a probe: every time for a visitor's call, the first time for background work. */
  breakerOpenMs: number;
  /** Longest pause for background work. */
  breakerMaxMs: number;
  /** Longest a foreground call waits for the rate-limit window to reopen. */
  foregroundRateWaitMs: number;
  now?: () => number;
  setTimer?: (fn: () => void, ms: number) => unknown;
}

export type GateRefusal =
  /** Paused after repeated failures; `retryInMs` until the next probe. */
  | { reason: "paused"; retryInMs: number }
  /** The rate-limit window is closed for longer than the caller may wait. */
  | { reason: "rateLimited"; retryInMs: number }
  /** Too many calls waiting, or no free slot within the caller's budget. */
  | { reason: "busy" };

export class GateRefusedError extends Error {
  readonly refusal: GateRefusal;
  constructor(refusal: GateRefusal) {
    super(`upstream gate: ${refusal.reason}`);
    this.name = "GateRefusedError";
    this.refusal = refusal;
  }
}

/**
 * The refusal behind an error thrown by `enter()`, or null for any
 * other error. Reads the shape, not the class: Next bundles this module
 * more than once while the copies share one gate (`globalThis`), and
 * `instanceof` doesn't recognise an error made by another copy.
 */
export function refusalOf(err: unknown): GateRefusal | null {
  const refusal = (err as { refusal?: unknown } | null)?.refusal;
  if (typeof refusal !== "object" || refusal === null) return null;
  return typeof (refusal as Partial<GateRefusal>).reason === "string" ? (refusal as GateRefusal) : null;
}

export interface GateReport {
  /**
   * - `ok`: the service answered usefully.
   * - `answered`: it answered with a refusal (4xx): alive, so not a failure of the service.
   * - `failed`: no usable answer (network, timeout, 5xx, unreadable body).
   */
  outcome: "ok" | "answered" | "failed";
  /** HTTP 429. */
  limited?: boolean;
  /** Calls left in the current window, from the answer's headers. */
  remaining?: number | null;
  /** Time until the window reopens. */
  resetInMs?: number | null;
}

export interface GatePass {
  /** Call exactly once when the HTTP call is over. Extra calls are ignored. */
  done(report: GateReport): void;
}

export interface GateStats {
  inFlight: number;
  waiting: number;
  consecutiveFailures: number;
  /** Time until a visitor's call may be the next probe, or null when not paused. */
  pausedForMs: number | null;
  /** Time until the rate-limit window reopens, or null. */
  limitedForMs: number | null;
}

export interface UpstreamGate {
  /** Resolves when the caller may make its call; rejects with `GateRefusedError`. */
  enter(lane: Lane, maxWaitMs: number): Promise<GatePass>;
  stats(): GateStats;
}

interface Waiter {
  lane: Lane;
  deadline: number;
  probe: boolean;
  resolve: (pass: GatePass) => void;
  reject: (err: Error) => void;
}

/** Bounds on what the service may ask us to wait, whatever its headers say. */
const MAX_WINDOW_WAIT_MS = 60_000;
const MAX_429_WAIT_MS = 120_000;
const DEFAULT_429_WAIT_MS = 5_000;
/** A probe out for this long is taken for lost (its caller never reported back). */
const PROBE_LOST_MS = 60_000;

export function createUpstreamGate(opts: GateOptions): UpstreamGate {
  const now = opts.now ?? Date.now;
  const setTimer = opts.setTimer ?? ((fn, ms) => setTimeout(fn, ms));
  const waiting: Record<Lane, Waiter[]> = { foreground: [], background: [] };
  let inFlight = 0;
  let lastBackgroundStart = -Infinity;
  // Rate-limit window.
  let limitedUntil = -Infinity;
  // Breaker.
  let consecutive = 0;
  let pausedAt = -Infinity;
  let backgroundPauseMs = opts.breakerOpenMs;
  let probing = false;
  let probeSince = 0;
  // One wake-up timer at a time (an earlier need arms another one).
  let armedFor = Infinity;

  const pausedUntil = (lane: Lane) =>
    pausedAt + (lane === "foreground" ? opts.breakerOpenMs : backgroundPauseMs);

  function arm(at: number) {
    if (at >= armedFor) return;
    armedFor = at;
    setTimer(() => {
      if (armedFor === at) armedFor = Infinity;
      pump();
    }, Math.max(0, at - now()));
  }

  function makePass(w: Waiter): GatePass {
    let over = false;
    return {
      done(report) {
        if (over) return;
        over = true;
        inFlight -= 1;
        const t = now();
        if (report.limited) {
          const wait = Math.min(Math.max(report.resetInMs ?? DEFAULT_429_WAIT_MS, 1_000), MAX_429_WAIT_MS);
          limitedUntil = Math.max(limitedUntil, t + wait);
        } else if (report.remaining === 0 && report.resetInMs && report.resetInMs > 0) {
          limitedUntil = Math.max(limitedUntil, t + Math.min(report.resetInMs, MAX_WINDOW_WAIT_MS));
        }
        if (report.outcome === "failed") {
          consecutive += 1;
          if (w.probe) {
            // The probe failed: background work stays away twice as long.
            probing = false;
            backgroundPauseMs = Math.min(backgroundPauseMs * 2, opts.breakerMaxMs);
            pausedAt = t;
          } else if (consecutive === opts.breakerThreshold) {
            backgroundPauseMs = opts.breakerOpenMs;
            pausedAt = t;
          }
        } else {
          consecutive = 0;
          pausedAt = -Infinity;
          backgroundPauseMs = opts.breakerOpenMs;
          if (w.probe) probing = false;
        }
        pump();
      },
    };
  }

  function start(w: Waiter) {
    inFlight += 1;
    if (w.lane === "background") lastBackgroundStart = now();
    w.resolve(makePass(w));
  }

  function refuse(w: Waiter, refusal: GateRefusal) {
    if (w.probe) probing = false;
    w.reject(new GateRefusedError(refusal));
  }

  function pump() {
    const t = now();
    // Calls that waited past their budget give up.
    for (const lane of ["foreground", "background"] as const) {
      for (let i = waiting[lane].length - 1; i >= 0; i--) {
        if (t > waiting[lane][i].deadline) refuse(waiting[lane].splice(i, 1)[0], { reason: "busy" });
      }
    }
    while (inFlight < opts.maxConcurrent && t >= limitedUntil) {
      const backgroundDue = t >= lastBackgroundStart + opts.backgroundSpacingMs;
      const next = waiting.foreground.shift() ?? (backgroundDue ? waiting.background.shift() : undefined);
      if (!next) break;
      start(next);
    }
    // Wake up for whatever is still waiting.
    const all = [...waiting.foreground, ...waiting.background];
    if (all.length === 0) return;
    let wake = Math.min(...all.map((w) => w.deadline + 1));
    if (t < limitedUntil) wake = Math.min(wake, limitedUntil);
    else if (inFlight < opts.maxConcurrent && waiting.background.length > 0) {
      wake = Math.min(wake, lastBackgroundStart + opts.backgroundSpacingMs);
    }
    arm(wake);
  }

  return {
    enter(lane, maxWaitMs) {
      const t = now();
      let probe = false;
      if (consecutive >= opts.breakerThreshold) {
        const until = pausedUntil(lane);
        if (t < until) {
          return Promise.reject(new GateRefusedError({ reason: "paused", retryInMs: until - t }));
        }
        if (probing && t - probeSince < PROBE_LOST_MS) {
          return Promise.reject(new GateRefusedError({ reason: "paused", retryInMs: 1_000 }));
        }
        probing = true;
        probeSince = t;
        probe = true;
      }
      const fail = (refusal: GateRefusal) => {
        if (probe) probing = false;
        return Promise.reject(new GateRefusedError(refusal));
      };
      if (t < limitedUntil) {
        const wait = limitedUntil - t;
        const allowed = lane === "foreground" ? Math.min(maxWaitMs, opts.foregroundRateWaitMs) : maxWaitMs;
        if (wait > allowed) return fail({ reason: "rateLimited", retryInMs: wait });
      }
      if (waiting[lane].length >= opts.maxWaiting[lane]) return fail({ reason: "busy" });
      return new Promise<GatePass>((resolve, reject) => {
        waiting[lane].push({ lane, deadline: t + Math.max(0, maxWaitMs), probe, resolve, reject });
        pump();
      });
    },
    stats() {
      const t = now();
      const until = pausedUntil("foreground");
      return {
        inFlight,
        waiting: waiting.foreground.length + waiting.background.length,
        consecutiveFailures: consecutive,
        pausedForMs: consecutive >= opts.breakerThreshold && t < until ? until - t : null,
        limitedForMs: t < limitedUntil ? limitedUntil - t : null,
      };
    },
  };
}
