/**
 * Listener portrait for the profile header, computed from the cached
 * history (`lib/listen-history.ts`) instead of ListenBrainz statistics.
 *
 * ListenBrainz keys its statistics by artist MBID, so an artist heard
 * both with and without an MBID showed up twice ("Pomme, Pomme") and
 * the month-vs-all-time comparison counted favourites as new. Here
 * every artist is keyed by its folded name, over listens that
 * `unifyIdentities` has already reconciled.
 *
 * Pure and client-safe: "now" and the time zone are passed in.
 */
import type { StoredListen } from "./listen-history-core.ts";
import { foldName } from "./listen-identity.ts";
import { makeLocalizer } from "./overview-stats.ts";

export const PORTRAIT_WINDOW_DAYS = 30;
/** An artist "stands out" at this multiple of the median of the window's top 25. */
const STANDOUT_MEDIAN_MULTIPLIER = 1.5;
const WINDOW_TOP = 25;
const BEFORE_TOP = 100;

export type ArchetypeId =
  | "sameThingOnRepeat"
  | "broadListener"
  | "nightOwl"
  | "morningListener"
  | "discoverer"
  | "habitualListener";

export interface Archetype {
  id: ArchetypeId;
  params?: Record<string, number>;
  tone: "primary" | "neutral";
}

export interface PortraitArtist {
  name: string;
  mbid: string | null;
}

export interface ListenerPortrait {
  /** Artists that stand out over the last 30 days (0 to 3). */
  spinning: PortraitArtist[];
  archetypes: Archetype[];
}

interface Tally {
  name: string;
  mbid: string | null;
  count: number;
}

function tally(listens: Iterable<StoredListen>): Tally[] {
  const map = new Map<string, Tally>();
  for (const l of listens) {
    const key = foldName(l.artist);
    if (!key) continue;
    const t = map.get(key);
    if (t) {
      t.count++;
      if (!t.mbid && l.artistMbids.length === 1) t.mbid = l.artistMbids[0];
    } else {
      map.set(key, {
        name: l.artist,
        mbid: l.artistMbids.length === 1 ? l.artistMbids[0] : null,
        count: 1,
      });
    }
  }
  return [...map.values()].sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
}

/** Gini coefficient: 0 = even spread, 1 = everything on one item. */
export function gini(values: number[]): number {
  const sorted = values.slice().sort((a, b) => a - b);
  const n = sorted.length;
  if (n === 0) return 0;
  const sum = sorted.reduce((s, v) => s + v, 0);
  if (sum === 0) return 0;
  let weighted = 0;
  for (let i = 0; i < n; i++) weighted += (i + 1) * sorted[i];
  return (2 * weighted) / (n * sum) - (n + 1) / n;
}

export function listenerPortrait(
  listens: StoredListen[],
  now: number,
  timeZone: string,
  complete: boolean,
): ListenerPortrait {
  const start = now - PORTRAIT_WINDOW_DAYS * 86400;
  const inWindow = listens.filter((l) => l.ts > start && l.ts <= now);
  const before = listens.filter((l) => l.ts <= start);

  // ─── Standouts of the last 30 days ─────────────────────────
  const windowTop = tally(inWindow).slice(0, WINDOW_TOP);
  const sortedCounts = windowTop.map((a) => a.count).sort((a, b) => a - b);
  const median = sortedCounts.length ? sortedCounts[Math.floor(sortedCounts.length / 2)] : 0;
  const threshold = Math.max(2, median * STANDOUT_MEDIAN_MULTIPLIER);
  const spinning = windowTop
    .filter((a) => a.count >= threshold)
    .slice(0, 3)
    .map(({ name, mbid }) => ({ name, mbid }));

  const archetypes: Archetype[] = [];

  // ─── Concentration over the top 100 tracks ─────────────────
  const tracks = new Map<string, number>();
  for (const l of listens) {
    if (l.ts > now) continue;
    const key = `${foldName(l.artist)}\u0000${foldName(l.track)}`;
    tracks.set(key, (tracks.get(key) ?? 0) + 1);
  }
  const topTracks = [...tracks.values()].sort((a, b) => b - a).slice(0, 100);
  if (topTracks.length >= 25) {
    const g = gini(topTracks);
    if (g > 0.6) archetypes.push({ id: "sameThingOnRepeat", tone: "primary" });
    else if (g < 0.35) archetypes.push({ id: "broadListener", tone: "neutral" });
  }

  // ─── Peak hour, in the display time zone ───────────────────
  if (listens.length >= 100) {
    const local = makeLocalizer(timeZone);
    const hours = new Array<number>(24).fill(0);
    for (const l of listens) if (l.ts <= now) hours[local(l.ts).h]++;
    const peak = hours.indexOf(Math.max(...hours));
    if (peak <= 4) archetypes.push({ id: "nightOwl", params: { hour: peak }, tone: "primary" });
    else if (peak <= 9) archetypes.push({ id: "morningListener", params: { hour: peak }, tone: "primary" });
  }

  // ─── Discovery: the window's top vs the top before it ──────
  // Needs the whole history: with only the newest pages on disk every
  // artist would look new.
  const beforeTop = tally(before).slice(0, BEFORE_TOP);
  if (complete && windowTop.length >= 10 && beforeTop.length >= 25) {
    const known = new Set(beforeTop.map((a) => foldName(a.name)));
    const newCount = windowTop.filter((a) => !known.has(foldName(a.name))).length;
    const share = newCount / windowTop.length;
    if (share >= 0.4) {
      archetypes.push({
        id: "discoverer",
        params: { newCount, total: windowTop.length },
        tone: "primary",
      });
    } else if (share <= 0.1) {
      archetypes.push({ id: "habitualListener", tone: "neutral" });
    }
  }

  archetypes.sort((a, b) => (a.tone === b.tone ? 0 : a.tone === "primary" ? -1 : 1));
  return { spinning, archetypes: archetypes.slice(0, 3) };
}
