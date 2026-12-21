/**
 * The owner's listening of one artist, computed from the cached history
 * (`lib/listen-history.ts`), and how it compares with the rest of the
 * world (ListenBrainz's artist stats). Pure and client-safe.
 *
 * A listen belongs to the artist when one of its artist MBIDs matches;
 * listens with no MBID at all fall back to an exact (case-insensitive)
 * name match, so unmapped scrobbles still count.
 */
import { artistKey, foldName } from "./listen-identity.ts";
import type { StoredListen } from "./listen-history-core.ts";
import { makeLocalizer, monthIndex } from "./overview-stats.ts";

export interface ArtistOwnerStats {
  count: number;
  /** Share of all the owner's listens, 0–1. */
  share: number;
  /** 1 = the owner's most played artist (all time). */
  rank: number;
  firstTs: number;
  lastTs: number;
  /** Current month and the 11 before, oldest first. */
  months: Array<{ year: number; month: number; count: number }>;
  /** The owner's most played tracks of this artist. */
  tracks: Array<{ name: string; mbid: string | null; count: number }>;
}

const norm = (s: string) => s.trim().toLowerCase();

export function belongsTo(l: StoredListen, artist: { mbid: string; name: string }): boolean {
  if (l.artistMbids.length > 0) return l.artistMbids.includes(artist.mbid);
  return norm(l.artist) === norm(artist.name);
}

export function artistOwnerStats(
  listens: StoredListen[],
  artist: { mbid: string; name: string },
  now: number,
  timeZone: string,
  trackLimit = 5,
): ArtistOwnerStats | null {
  const mine = listens.filter((l) => belongsTo(l, artist));
  if (mine.length === 0) return null;

  // Rank among the owner's artists, by primary artist like the overview's tops.
  const perArtist = new Map<string, number>();
  for (const l of listens) {
    const key = artistKey(l);
    perArtist.set(key, (perArtist.get(key) ?? 0) + 1);
  }
  // `mine` also counts guest appearances: comparing it with totals that
  // don't would rank this artist above where the tops show them.
  const asPrimary =
    (perArtist.get(artist.mbid) ?? 0) + (perArtist.get(`n:${foldName(artist.name)}`) ?? 0) || mine.length;
  const rank = 1 + [...perArtist.values()].filter((c) => c > asPrimary).length;

  const local = makeLocalizer(timeZone);
  const n = local(now);
  const last = monthIndex(n.y, n.m);
  const months = Array.from({ length: 12 }, (_, i) => {
    const mi = last - 11 + i;
    return { year: Math.floor(mi / 12), month: (mi % 12) + 1, count: 0 };
  });
  const tracks = new Map<string, { name: string; mbid: string | null; count: number }>();
  let firstTs = mine[0].ts;
  let lastTs = mine[0].ts;
  for (const l of mine) {
    if (l.ts < firstTs) firstTs = l.ts;
    if (l.ts > lastTs) lastTs = l.ts;
    const p = local(l.ts);
    const slot = monthIndex(p.y, p.m) - (last - 11);
    if (slot >= 0 && slot < 12) months[slot].count++;
    const tk = l.recordingMbid ?? `n:${norm(l.track)}`;
    const t = tracks.get(tk);
    if (t) t.count++;
    else tracks.set(tk, { name: l.track, mbid: l.recordingMbid, count: 1 });
  }

  return {
    count: mine.length,
    share: mine.length / listens.length,
    rank,
    firstTs,
    lastTs,
    months,
    tracks: [...tracks.values()]
      .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name))
      .slice(0, trackLimit),
  };
}

/**
 * Where the owner stands among the artist's listeners worldwide:
 * their rank in ListenBrainz's top-listeners list (null when absent),
 * and their share of the artist's worldwide listens.
 */
export function worldComparison(
  owner: string,
  ownerCount: number,
  world: { total_listen_count?: number; listeners?: Array<{ user_name: string; listen_count: number }> } | null,
): { listenerRank: number | null; worldShare: number | null } {
  if (!world) return { listenerRank: null, worldShare: null };
  const idx = (world.listeners ?? []).findIndex((x) => norm(x.user_name) === norm(owner));
  const total = world.total_listen_count ?? 0;
  return {
    listenerRank: idx >= 0 ? idx + 1 : null,
    worldShare: total > 0 ? Math.min(1, ownerCount / total) : null,
  };
}
