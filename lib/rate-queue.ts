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

  function pump() {
    if (armed || (lanes.foreground.length === 0 && lanes.background.length === 0)) return;
    armed = true;
    const wait = Math.max(0, lastAt + opts.intervalMs - now());
    setTimer(() => {
      armed = false;
      // Chosen when the slot opens, not when the timer was set, so a
      // visitor arriving while background work waits still goes first.
      const next = lanes.foreground.shift() ?? lanes.background.shift();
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
  };
}
