/**
 * The day-by-day replay of the Relations map: what the server sends
 * (`/api/relations/timeline`), where the map is on a day (`replayCursor`)
 * and what the page says about it (`replayMonth`). Pure and client-safe
 * (`lib/relations-replay.test.ts`).
 */
import type { ArtistGraph } from "./artist-graph-types.ts";
import type { StoredListen } from "./listen-history-core.ts";

const DAY_MS = 86_400_000;

export interface RelationsTimeline {
  /** The build of the graph the counts follow (node order). */
  builtAt: number;
  /** First day: year, month 1-12, day of the month. */
  start: [number, number, number];
  /** Number of days, from `start` to the latest listen. */
  days: number;
  /** Per node, its listens as [day offset, listens, day offset, listens, …], oldest first. */
  counts: number[][];
}

/** Listens per artist and day, in the display time zone. Null when nothing was listened to. */
export function relationsTimeline(
  graph: Pick<ArtistGraph, "nodes" | "builtAt">,
  listens: readonly StoredListen[],
  localize: (ts: number) => { y: number; m: number; d: number },
): RelationsTimeline | null {
  const index = new Map(graph.nodes.map((n, i) => [n.id, i]));
  const by: Map<number, number>[] = graph.nodes.map(() => new Map());
  let first = Infinity;
  let last = -Infinity;
  for (const l of listens) {
    let day: number | null = null;
    for (const mbid of new Set(l.artistMbids)) {
      const i = index.get(mbid);
      if (i === undefined) continue;
      if (day === null) {
        const { y, m, d } = localize(l.ts);
        day = Date.UTC(y, m - 1, d) / DAY_MS;
        first = Math.min(first, day);
        last = Math.max(last, day);
      }
      by[i].set(day, (by[i].get(day) ?? 0) + 1);
    }
  }
  if (first > last) return null;
  const start = new Date(first * DAY_MS);
  return {
    builtAt: graph.builtAt,
    start: [start.getUTCFullYear(), start.getUTCMonth() + 1, start.getUTCDate()],
    days: last - first + 1,
    counts: by.map((m) => [...m.entries()].sort((a, b) => a[0] - b[0]).flatMap(([day, n]) => [day - first, n])),
  };
}

/** A day of the timeline, as midnight UTC: format it with `timeZone: "UTC"`. */
export function dateAt(timeline: Pick<RelationsTimeline, "start">, offset: number): Date {
  const [y, m, d] = timeline.start;
  return new Date(Date.UTC(y, m - 1, d + offset));
}

export interface ReplayMove {
  /** Artists heard for the first time since the day before the move. Empty when going back. */
  born: number[];
  /** Artists whose count changed. */
  changed: number[];
}

export interface ReplayCursor {
  /** -1 before the first day. */
  readonly day: number;
  /** Listens from the start to the end of `day`, per node. */
  readonly counts: number[];
  moveTo(day: number): ReplayMove;
}

/** Walks through the timeline, only touching the artists whose count changes: cheap enough for every frame. */
export function replayCursor(timeline: Pick<RelationsTimeline, "counts">): ReplayCursor {
  const all = timeline.counts;
  const counts = new Array<number>(all.length).fill(0);
  /** Next pair to read, per node. */
  const next = new Array<number>(all.length).fill(0);
  let day = -1;
  return {
    get day() {
      return day;
    },
    counts,
    moveTo(to) {
      const move: ReplayMove = { born: [], changed: [] };
      all.forEach((pairs, i) => {
        const before = counts[i];
        if (to < day) while (next[i] > 0 && pairs[next[i] - 2] > to) counts[i] -= pairs[(next[i] -= 2) + 1];
        else for (; next[i] < pairs.length && pairs[next[i]] <= to; next[i] += 2) counts[i] += pairs[next[i] + 1];
        if (counts[i] === before) return;
        move.changed.push(i);
        if (before === 0) move.born.push(i);
      });
      day = to;
      return move;
    },
  };
}

export interface ReplayMonth {
  /** Artists heard from the start to that day. */
  heard: number;
  /** From the first of the month to that day: artists heard for the first time. */
  fresh: number;
  /** …the most played artist… */
  top: number | null;
  /** …and the listens by artists of the map (a listen by two artists counts for both). */
  listens: number;
}

/** What is said about a day: the map so far, and its month up to that day (a day alone goes by too fast to read). */
export function replayMonth(timeline: Pick<RelationsTimeline, "counts" | "start">, day: number): ReplayMonth {
  const from = day - dateAt(timeline, day).getUTCDate() + 1;
  const out: ReplayMonth = { heard: 0, fresh: 0, top: null, listens: 0 };
  let best = 0;
  timeline.counts.forEach((pairs, i) => {
    if (!pairs.length || pairs[0] > day) return;
    out.heard++;
    if (pairs[0] >= from) out.fresh++;
    let month = 0;
    for (let p = pairs.length - 2; p >= 0 && pairs[p] >= from; p -= 2) if (pairs[p] <= day) month += pairs[p + 1];
    out.listens += month;
    if (month > best) {
      best = month;
      out.top = i;
    }
  });
  return out;
}

/** Slow enough to see the days go by… */
const DAYS_PER_SECOND = 8;
/** …unless the whole history would then take longer than this. */
const LONGEST_S = 75;

/** Days that go by each second at normal speed. */
export function replayPace(days: number): number {
  return Math.max(DAYS_PER_SECOND, days / LONGEST_S);
}
