/**
 * A one-call-per-interval queue with two lanes. MusicBrainz allows one
 * request per second, so every call waits for its slot; calls made for
 * a visitor ("foreground") always take the next slot before background
 * work such as warming the image cache. Pure (timers and clock are
 * injectable), so the ordering rules are unit-tested.
 */

export type Lane = "foreground" | "background";

export class QueueFullError extends Error {
  constructor(lane: Lane) {
    super(`${lane} queue full`);
  }
}

export interface RateQueue {
  /** Resolves when the caller may make its call. Throws QueueFullError past the lane's cap. */
  slot(lane: Lane): Promise<void>;
  /** Callers waiting in a lane. */
  depth(lane: Lane): number;
  /**
   * Keep background calls waiting for `ms` (visitors still get their
   * slots). Used when the upstream says it is busy, so cache warming
   * backs off instead of taking the next slot from a visitor's retry.
   */
  holdBackground(ms: number): void;
}

export interface RateQueueOptions {
  intervalMs: number;
  maxForeground: number;
  maxBackground: number;
  now?: () => number;
  setTimer?: (fn: () => void, ms: number) => unknown;
}

export function createRateQueue(opts: RateQueueOptions): RateQueue {
  const now = opts.now ?? Date.now;
  const setTimer = opts.setTimer ?? ((fn, ms) => setTimeout(fn, ms));
  const lanes: Record<Lane, Array<() => void>> = { foreground: [], background: [] };
  let lastAt = -Infinity;
  let armed = false;
  let backgroundHeldUntil = -Infinity;
  // Separate from `armed`: a visitor arriving during a hold must not wait for it.
  let holdTimerSet = false;

  function pump() {
    if (armed) return;
    const backgroundReady = lanes.background.length > 0 && now() >= backgroundHeldUntil;
    if (lanes.foreground.length === 0 && !backgroundReady) {
      // Only held background work left: wake up when the hold ends.
      if (lanes.background.length > 0 && !holdTimerSet) {
        holdTimerSet = true;
        setTimer(() => {
          holdTimerSet = false;
          pump();
        }, Math.max(0, backgroundHeldUntil - now()));
      }
      return;
    }
    armed = true;
    const wait = Math.max(0, lastAt + opts.intervalMs - now());
    setTimer(() => {
      armed = false;
      // Chosen when the slot opens, not when the timer was set, so a
      // visitor arriving while background work waits still goes first.
      const next =
        lanes.foreground.shift() ??
        (now() >= backgroundHeldUntil ? lanes.background.shift() : undefined);
      if (next) {
        lastAt = now();
        next();
      }
      pump();
    }, wait);
  }

  return {
    slot(lane) {
      const cap = lane === "foreground" ? opts.maxForeground : opts.maxBackground;
      if (lanes[lane].length >= cap) return Promise.reject(new QueueFullError(lane));
      return new Promise<void>((resolve) => {
        lanes[lane].push(resolve);
        pump();
      });
    },
    depth: (lane) => lanes[lane].length,
    holdBackground(ms) {
      backgroundHeldUntil = Math.max(backgroundHeldUntil, now() + ms);
    },
  };
}
