/**
 * What the overview's first block says about the track it shows: how many
 * times the owner has played it. Pure and client-safe.
 */
import type { StoredListen } from "./listen-history-core.ts";
import { nameFolder } from "./listen-identity.ts";
import { trackMatcher } from "./track-owner-stats.ts";

export interface PlayFact {
  mbid: string | null;
  artist: string;
  track: string;
  /** Listens of the track in the whole history. */
  count: number;
  /** Its newest listen in the history (unix s). */
  lastTs: number;
}

/** Under this gap, a play can't be told apart from the history's newest one. */
export const SAME_PLAY_SECONDS = 600;

/** Play counts of the newest `limit` listens' tracks (`listens` newest first). */
export function playFacts(listens: readonly StoredListen[], limit = 10): PlayFact[] {
  const fold = nameFolder();
  const out: PlayFact[] = [];
  for (const l of listens.slice(0, limit)) {
    if (findFact(out, { mbid: l.recordingMbid, artist: l.artist, track: l.track })) continue;
    const isTrack = trackMatcher(
      { mbid: l.recordingMbid ?? "", title: l.track, artist: { mbid: l.artistMbids[0] ?? null, name: l.artist } },
      fold,
    );
    let count = 0;
    for (const o of listens) if (isTrack(o)) count++;
    out.push({ mbid: l.recordingMbid, artist: l.artist, track: l.track, count, lastTs: l.ts });
  }
  return out;
}

export interface ShownTrack {
  mbid: string | null;
  artist: string;
  track: string;
}

/** Same recording, or same names when either has no MBID. */
export function sameTrack(a: ShownTrack, b: ShownTrack): boolean {
  if (a.mbid && b.mbid) return a.mbid === b.mbid;
  const key = (t: ShownTrack) => `${t.artist}|${t.track}`.toLowerCase();
  return key(a) === key(b);
}

function findFact(facts: readonly PlayFact[], shown: ShownTrack): PlayFact | undefined {
  return facts.find((f) => sameTrack(f, shown));
}

/**
 * Which play of the track this is (1 = the first), or null when it isn't
 * sure: a track the page has no count for, or a play too close to the newest
 * one known to tell whether they are the same. `ts` is now for a track
 * still playing.
 */
export function playNumber(facts: readonly PlayFact[], shown: ShownTrack, ts: number): number | null {
  const fact = findFact(facts, shown);
  if (!fact) return null;
  const gap = ts - fact.lastTs;
  if (gap <= 0) return fact.count;
  return gap < SAME_PLAY_SECONDS ? null : fact.count + 1;
}
