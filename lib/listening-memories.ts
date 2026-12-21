/**
 * "Memories" drawn from the owner's history: what was played on this
 * calendar day in earlier years, artists whose first listen has its
 * anniversary this week, and artists played a lot then left aside.
 * Pure and client-safe: the history, "now" and the localizer come in.
 */
import type { StoredListen } from "./listen-history-core.ts";
import { topsOf, type ArtistTop, type TrackTop } from "./listen-aggregate.ts";
import { artistKey } from "./listen-identity.ts";
import type { LocalParts } from "./overview-stats.ts";

const DAY = 86_400;

export interface OnThisDayYear {
  year: number;
  yearsAgo: number;
  count: number;
  artists: ArtistTop[];
  tracks: TrackTop[];
}

/**
 * Listens of the same local month and day in each earlier year, newest
 * year first. February 29 is matched only in leap years.
 */
export function onThisDay(
  listens: StoredListen[],
  now: number,
  localize: (ts: number) => LocalParts,
  limit = 3,
): OnThisDayYear[] {
  const today = localize(now);
  const byYear = new Map<number, StoredListen[]>();
  for (const l of listens) {
    const p = localize(l.ts);
    if (p.y >= today.y || p.m !== today.m || p.d !== today.d) continue;
    const list = byYear.get(p.y);
    if (list) list.push(l);
    else byYear.set(p.y, [l]);
  }
  return [...byYear.entries()]
    .sort((a, b) => b[0] - a[0])
    .map(([year, inDay]) => {
      const tops = topsOf(inDay, limit);
      return {
        year,
        yearsAgo: today.y - year,
        count: inDay.length,
        artists: tops.artists,
        tracks: tops.tracks,
      };
    });
}

interface ArtistSummary {
  artist_name: string;
  artist_mbid: string | null;
  listen_count: number;
  firstTs: number;
  lastTs: number;
}

/** One row per artist (newest metadata kept), with first and last listen. */
export function artistSummaries(listens: StoredListen[]): ArtistSummary[] {
  const rows = new Map<string, ArtistSummary>();
  // Newest first: the first listen seen is the newest.
  for (const l of listens) {
    const key = artistKey(l);
    const row = rows.get(key);
    if (row) {
      row.listen_count++;
      if (l.ts < row.firstTs) row.firstTs = l.ts;
      if (l.ts > row.lastTs) row.lastTs = l.ts;
    } else {
      rows.set(key, {
        artist_name: l.artist,
        artist_mbid: l.artistMbids[0] ?? null,
        listen_count: 1,
        firstTs: l.ts,
        lastTs: l.ts,
      });
    }
  }
  return [...rows.values()];
}

export interface ArtistAnniversary {
  artist_name: string;
  artist_mbid: string | null;
  listen_count: number;
  firstTs: number;
  /** Whole years since the first listen, on the anniversary day. */
  years: number;
  /** 0 = today, 1 = tomorrow… */
  inDays: number;
}

/** Days from `from` to the next `m`/`d` (0 when it is today). */
function daysUntil(from: LocalParts, m: number, d: number): number {
  const start = Date.UTC(from.y, from.m - 1, from.d);
  let target = Date.UTC(from.y, m - 1, d);
  if (target < start) target = Date.UTC(from.y + 1, m - 1, d);
  return Math.round((target - start) / (DAY * 1000));
}

/**
 * Artists whose first listen turns one year old or more within the
 * next `windowDays` days (today included), for artists with at least
 * `minListens` listens. Soonest first, then most played.
 */
export function artistAnniversaries(
  listens: StoredListen[],
  now: number,
  localize: (ts: number) => LocalParts,
  { windowDays = 7, minListens = 20, limit = 5 } = {},
): ArtistAnniversary[] {
  const today = localize(now);
  const out: ArtistAnniversary[] = [];
  for (const a of artistSummaries(listens)) {
    if (a.listen_count < minListens) continue;
    const first = localize(a.firstTs);
    const inDays = daysUntil(today, first.m, first.d);
    if (inDays >= windowDays) continue;
    const anniversaryYear = today.y + (Date.UTC(today.y, first.m - 1, first.d) < Date.UTC(today.y, today.m - 1, today.d) ? 1 : 0);
    const years = anniversaryYear - first.y;
    if (years < 1) continue;
    out.push({ ...a, years, inDays });
  }
  return out
    .sort((a, b) => a.inDays - b.inDays || b.listen_count - a.listen_count)
    .slice(0, limit)
    .map(({ artist_name, artist_mbid, listen_count, firstTs, years, inDays }) => ({
      artist_name,
      artist_mbid,
      listen_count,
      firstTs,
      years,
      inDays,
    }));
}

export interface Rediscovery {
  artist_name: string;
  artist_mbid: string | null;
  listen_count: number;
  lastTs: number;
}

/**
 * Artists played at least `minListens` times whose last listen is more
 * than `idleDays` days old: the most played first.
 */
export function rediscoveries(
  listens: StoredListen[],
  now: number,
  { minListens = 30, idleDays = 180, limit = 6 } = {},
): Rediscovery[] {
  const cutoff = now - idleDays * DAY;
  return artistSummaries(listens)
    .filter((a) => a.listen_count >= minListens && a.lastTs < cutoff)
    .sort((a, b) => b.listen_count - a.listen_count || b.lastTs - a.lastTs)
    .slice(0, limit)
    .map(({ artist_name, artist_mbid, listen_count, lastTs }) => ({
      artist_name,
      artist_mbid,
      listen_count,
      lastTs,
    }));
}

/** The artist first heard in a month who went on to be played the most. */
export interface MonthDiscovery {
  name: string;
  mbid: string | null;
  count: number;
}

/**
 * One marker per month of the window ("YYYY-MM" keys): the artist whose
 * first listen fell in that local month and who has the most listens
 * since (at least `minListens`). Months with no such artist are absent.
 */
export function monthDiscoveries(
  listens: StoredListen[],
  monthKeys: readonly string[],
  localize: (ts: number) => LocalParts,
  minListens = 10,
): Record<string, MonthDiscovery> {
  const wanted = new Set(monthKeys);
  const out: Record<string, MonthDiscovery> = {};
  for (const a of artistSummaries(listens)) {
    if (a.listen_count < minListens) continue;
    const p = localize(a.firstTs);
    const key = `${p.y}-${String(p.m).padStart(2, "0")}`;
    if (!wanted.has(key)) continue;
    const best = out[key];
    if (!best || a.listen_count > best.count) {
      out[key] = { name: a.artist_name, mbid: a.artist_mbid, count: a.listen_count };
    }
  }
  return out;
}
