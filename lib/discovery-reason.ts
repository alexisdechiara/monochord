/**
 * Why a recent discovery fits the owner's taste, without AI: the
 * artists MusicBrainz relates to it (collaborations, members, …) that
 * the owner already listened to before discovering it. Pure, tested in
 * `lib/discovery-reason.test.ts`. The AI usage `discoveryWhy` writes a
 * sentence when it is on; this is what shows otherwise.
 */
import type { StoredListen } from "./listen-history-core.ts";

const DAY = 86_400;

export interface RelatedArtist {
  mbid: string;
  name: string;
}

/**
 * Null unless the artist was first heard in the last `windowDays` and
 * played at least `minListens` times since; otherwise the related
 * artists the owner knew before (most played first, at most 3).
 * Listens are newest first.
 */
export function discoveryReason(
  listens: StoredListen[],
  mbid: string,
  nowTs: number,
  related: RelatedArtist[],
  { windowDays = 60, minListens = 3 } = {},
): { firstTs: number; count: number; related: RelatedArtist[] } | null {
  let firstTs = Infinity;
  let count = 0;
  for (const l of listens) {
    if (l.artistMbids.includes(mbid)) {
      count++;
      if (l.ts < firstTs) firstTs = l.ts;
    }
  }
  if (count < minListens || firstTs < nowTs - windowDays * DAY || firstTs > nowTs) return null;
  const wanted = new Map(related.filter((r) => r.mbid !== mbid).map((r) => [r.mbid, r]));
  const before = new Map<string, number>();
  for (const l of listens) {
    if (l.ts >= firstTs) continue;
    for (const id of l.artistMbids) if (wanted.has(id)) before.set(id, (before.get(id) ?? 0) + 1);
  }
  const known = [...before.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 3)
    .map(([id]) => wanted.get(id)!);
  return { firstTs, count, related: known };
}
