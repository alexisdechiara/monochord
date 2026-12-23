/**
 * The owner's listening of one track, computed from the cached history
 * (`lib/listen-history.ts`). Pure and client-safe.
 *
 * A listen is of the track when its recording MBID matches; one without
 * a recording MBID falls back to the title and artist names.
 */
import { belongsTo } from "./artist-owner-stats.ts";
import { lastTwelveMonths, type MonthSlot } from "./last-months.ts";
import { artistKey, foldName, nameFolder } from "./listen-identity.ts";
import type { StoredListen } from "./listen-history-core.ts";
import { SESSION_GAP_SECONDS } from "./listens-query.ts";
import { dayKey, makeLocalizer } from "./overview-stats.ts";

export interface TrackIdentity {
  /** Recording MBID. */
  mbid: string;
  title: string;
  artist: { mbid: string | null; name: string };
}

export type DayPart = "night" | "morning" | "midday" | "afternoon" | "evening";

export interface TrackOwnerStats {
  count: number;
  /** 1 = the owner's most played track (all time). */
  rank: number;
  firstTs: number;
  lastTs: number;
  /** Most listens in one local day; `ts` is the first of them. */
  biggestDay: { count: number; ts: number };
  months: MonthSlot[];
  /** What the owner plays right after it, most often first (twice at least). */
  next: Array<{ listen: StoredListen; count: number }>;
  latest: Array<{ ts: number; part: DayPart }>;
}

export function dayPart(hour: number): DayPart {
  if (hour < 5) return "night";
  if (hour < 11) return "morning";
  if (hour < 14) return "midday";
  if (hour < 18) return "afternoon";
  return "evening";
}

/** Tells whether a listen is of the track. */
export function trackMatcher(track: TrackIdentity, fold = nameFolder()): (l: StoredListen) => boolean {
  const title = foldName(track.title);
  const { mbid, name } = track.artist;
  const folded = foldName(name);
  return (l) => {
    if (l.recordingMbid) return l.recordingMbid === track.mbid;
    if (fold(l.track) !== title) return false;
    return mbid ? belongsTo(l, { mbid, name }) : fold(l.artist) === folded;
  };
}

export function trackOwnerStats(
  listens: readonly StoredListen[],
  track: TrackIdentity,
  now: number,
  timeZone: string,
  { nextLimit = 5, latestLimit = 5 } = {},
): TrackOwnerStats | null {
  const fold = nameFolder();
  const isTrack = trackMatcher(track, fold);
  const trackKey = (l: StoredListen) => l.recordingMbid ?? `${artistKey(l)}|${fold(l.track)}`;
  const mine: StoredListen[] = [];
  const others = new Map<string, number>();
  const next = new Map<string, { listen: StoredListen; count: number }>();
  listens.forEach((l, i) => {
    if (!isTrack(l)) {
      const key = trackKey(l);
      others.set(key, (others.get(key) ?? 0) + 1);
      return;
    }
    mine.push(l);
    // Newest first: the listen played right after sits just before.
    const after = i > 0 ? listens[i - 1] : null;
    if (!after || after.ts - l.ts > SESSION_GAP_SECONDS || isTrack(after)) return;
    const key = trackKey(after);
    const row = next.get(key);
    if (row) row.count++;
    else next.set(key, { listen: after, count: 1 });
  });
  if (mine.length === 0) return null;

  const local = makeLocalizer(timeZone);
  const days = new Map<string, { count: number; ts: number }>();
  for (const l of mine) {
    const p = local(l.ts);
    const key = dayKey(p.y, p.m, p.d);
    const day = days.get(key);
    if (day) {
      day.count++;
      day.ts = l.ts;
    } else days.set(key, { count: 1, ts: l.ts });
  }
  // On a tie, the most recent day (days come newest first).
  const biggestDay = [...days.values()].reduce((a, b) => (b.count > a.count ? b : a));

  return {
    count: mine.length,
    rank: 1 + [...others.values()].filter((c) => c > mine.length).length,
    firstTs: mine[mine.length - 1].ts,
    lastTs: mine[0].ts,
    biggestDay,
    months: lastTwelveMonths(mine.map((l) => l.ts), now, timeZone),
    next: [...next.values()]
      .filter((n) => n.count > 1)
      .sort((a, b) => b.count - a.count || b.listen.ts - a.listen.ts)
      .slice(0, nextLimit),
    latest: mine.slice(0, latestLimit).map((l) => ({ ts: l.ts, part: dayPart(local(l.ts).h) })),
  };
}
