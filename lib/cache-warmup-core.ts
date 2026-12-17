/**
 * Which artists the cache warm-up resolves photos for: the most played
 * over the periods the profile pages show first (this month, the last
 * 12 months, all time), most played first, each artist once. Pure and
 * unit-tested; `lib/cache-warmup.ts` runs it.
 */
import type { StoredListen } from "./listen-history-core.ts";
import { topsOf } from "./listen-aggregate.ts";

export interface WarmArtist {
  mbid: string;
  name: string;
}

const DAY = 86_400;

/** Newest-first listens → artists to warm, at most `limit`. */
export function artistsToWarm(listens: StoredListen[], nowTs: number, limit = 60): WarmArtist[] {
  const since = (ts: number) => {
    const end = listens.findIndex((l) => l.ts < ts);
    return end === -1 ? listens : listens.slice(0, end);
  };
  const windows = [since(nowTs - 31 * DAY), since(nowTs - 365 * DAY), listens];
  const out: WarmArtist[] = [];
  const seen = new Set<string>();
  // Interleave the windows so each gets its head warmed first.
  // Extra rows per window make up for artists skipped (no MBID, seen).
  const lists = windows.map((w) => topsOf(w, limit * 2).artists);
  for (let i = 0; out.length < limit && lists.some((l) => i < l.length); i++) {
    for (const list of lists) {
      const a = list[i];
      if (!a?.artist_mbid || seen.has(a.artist_mbid)) continue;
      seen.add(a.artist_mbid);
      out.push({ mbid: a.artist_mbid, name: a.artist_name });
      if (out.length >= limit) break;
    }
  }
  return out;
}
