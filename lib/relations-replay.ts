/**
 * The month-by-month replay of the Relations map: what the server sends
 * (`/api/relations/timeline`) and what the page shows for a month. Pure and
 * client-safe (`lib/relations-replay.test.ts`).
 */
import type { ArtistGraph } from "./artist-graph-types.ts";
import type { StoredListen } from "./listen-history-core.ts";

export interface RelationsTimeline {
  /** The build of the graph the counts follow (node order). */
  builtAt: number;
  /** First month: year, and month 1-12. */
  start: [number, number];
  /** Number of months, from `start` to the latest listen. */
  months: number;
  /** Per node, its listens as [month offset, listens, month offset, listens, …], oldest first. */
  counts: number[][];
}

/** Listens per artist and month, in the display time zone. Null when nothing was listened to. */
export function relationsTimeline(
  graph: Pick<ArtistGraph, "nodes" | "builtAt">,
  listens: readonly StoredListen[],
  localize: (ts: number) => { y: number; m: number },
): RelationsTimeline | null {
  const index = new Map(graph.nodes.map((n, i) => [n.id, i]));
  const by: Map<number, number>[] = graph.nodes.map(() => new Map());
  let first = Infinity;
  let last = -Infinity;
  for (const l of listens) {
    let month: number | null = null;
    for (const mbid of new Set(l.artistMbids)) {
      const i = index.get(mbid);
      if (i === undefined) continue;
      if (month === null) {
        const { y, m } = localize(l.ts);
        month = y * 12 + m - 1;
        first = Math.min(first, month);
        last = Math.max(last, month);
      }
      by[i].set(month, (by[i].get(month) ?? 0) + 1);
    }
  }
  if (first > last) return null;
  return {
    builtAt: graph.builtAt,
    start: [Math.floor(first / 12), (first % 12) + 1],
    months: last - first + 1,
    counts: by.map((m) => [...m.entries()].sort((a, b) => a[0] - b[0]).flatMap(([month, n]) => [month - first, n])),
  };
}

/** Year and month (1-12) of a month of the timeline. */
export function monthAt(timeline: Pick<RelationsTimeline, "start">, offset: number): { year: number; month: number } {
  const at = timeline.start[0] * 12 + timeline.start[1] - 1 + offset;
  return { year: Math.floor(at / 12), month: (at % 12) + 1 };
}

export interface ReplayMonth {
  /** Listens from the start to the end of that month, per node: what the points show. */
  counts: number[];
  /** Artists first heard that month, the most played of the month first. */
  fresh: number[];
  /** The month's most played artist. */
  top: number | null;
  /** Listens of the month by artists of the map (a listen by two artists counts for both). */
  listens: number;
}

export function replayMonth(timeline: Pick<RelationsTimeline, "counts">, offset: number): ReplayMonth {
  const counts = new Array<number>(timeline.counts.length).fill(0);
  const fresh: [number, number][] = [];
  let top: number | null = null;
  let best = 0;
  let listens = 0;
  timeline.counts.forEach((pairs, i) => {
    for (let p = 0; p < pairs.length && pairs[p] <= offset; p += 2) {
      counts[i] += pairs[p + 1];
      if (pairs[p] !== offset) continue;
      listens += pairs[p + 1];
      if (p === 0) fresh.push([i, pairs[p + 1]]);
      if (pairs[p + 1] > best) {
        best = pairs[p + 1];
        top = i;
      }
    }
  });
  return { counts, fresh: fresh.sort((a, b) => b[1] - a[1] || a[0] - b[0]).map(([i]) => i), top, listens };
}

/** The whole replay takes about this long, whatever the length of the history… */
const REPLAY_MS = 40_000;
/** …within what the eye can follow. */
const MIN_STEP_MS = 220;
const MAX_STEP_MS = 800;

/** How long each month stays on screen while playing. */
export function replayStep(months: number): number {
  return Math.round(Math.min(MAX_STEP_MS, Math.max(MIN_STEP_MS, REPLAY_MS / Math.max(1, months))));
}
