/**
 * Facts for the profile header, computed from the cached history
 * (`lib/listen-history.ts`). Pure and client-safe: "now" and the time
 * zone are passed in, nothing is fetched.
 *
 * - `since`: the month of the oldest listen in the history.
 * - `discovery`: the artist first heard this month (local calendar
 *   month) that was played the most this month. Only meaningful once
 *   the whole history is on disk: before that, "first heard" can't be
 *   told apart from "older listens not fetched yet", so the caller
 *   passes `complete` and gets no discovery until then.
 */
import type { StoredListen } from "./listen-history-core.ts";
import { makeLocalizer, monthIndex } from "./overview-stats.ts";
import { foldName } from "./listen-identity.ts";

/** Fewer plays than this and a "discovery" is just something heard once. */
export const DISCOVERY_MIN_PLAYS = 3;

export interface ProfileFacts {
  since: { year: number; month: number } | null;
  discovery: { name: string; mbid: string | null; count: number } | null;
}

/** By folded name: the same artist with and without an MBID is one artist. */
const artistKey = (l: StoredListen) => foldName(l.artist);

export function profileFacts(
  listens: StoredListen[],
  now: number,
  timeZone: string,
  complete: boolean,
): ProfileFacts {
  if (listens.length === 0) return { since: null, discovery: null };
  const local = makeLocalizer(timeZone);

  let oldest = listens[0].ts;
  for (const l of listens) if (l.ts < oldest) oldest = l.ts;
  const o = local(oldest);
  const since = { year: o.y, month: o.m };
  if (!complete) return { since, discovery: null };

  const n = local(now);
  const thisMonth = monthIndex(n.y, n.m);
  const firstSeen = new Map<string, number>();
  const plays = new Map<string, { name: string; mbid: string | null; count: number; first: number }>();
  for (const l of listens) {
    const key = artistKey(l);
    const p = local(l.ts);
    const mi = monthIndex(p.y, p.m);
    const prev = firstSeen.get(key);
    if (prev === undefined || mi < prev) firstSeen.set(key, mi);
    if (mi !== thisMonth || l.ts > now) continue;
    const entry = plays.get(key);
    if (entry) {
      entry.count++;
      if (l.ts < entry.first) entry.first = l.ts;
      if (!entry.mbid && l.artistMbids.length === 1) entry.mbid = l.artistMbids[0];
    } else {
      plays.set(key, { name: l.artist, mbid: l.artistMbids[0] ?? null, count: 1, first: l.ts });
    }
  }

  let best: { name: string; mbid: string | null; count: number; first: number } | null = null;
  for (const [key, entry] of plays) {
    if (firstSeen.get(key) !== thisMonth || entry.count < DISCOVERY_MIN_PLAYS) continue;
    if (!best || entry.count > best.count || (entry.count === best.count && entry.first < best.first)) {
      best = entry;
    }
  }
  return {
    since,
    discovery: best ? { name: best.name, mbid: best.mbid, count: best.count } : null,
  };
}
