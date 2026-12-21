/**
 * Pure helpers for the /listens page: filter the cached history by
 * period, text and artist, group it by local day, and cut it into
 * listening sessions. No I/O, so the rules are unit-tested.
 */
import type { StoredListen } from "./listen-history-core.ts";
import type { LocalParts } from "./overview-stats.ts";
import type { Listen } from "./clients/listenbrainz.ts";

export const LISTENS_PERIODS = ["today", "7d", "30d", "all"] as const;
export type ListensPeriod = (typeof LISTENS_PERIODS)[number];
export const DEFAULT_PERIOD: ListensPeriod = "all";

export function parsePeriod(raw: string | undefined): ListensPeriod {
  return (LISTENS_PERIODS as readonly string[]).includes(raw ?? "")
    ? (raw as ListensPeriod)
    : DEFAULT_PERIOD;
}

/** Lower case, no accents, single spaces: "Beyoncé " matches "beyonce". */
export function fold(s: string): string {
  return s
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

/** A calendar month in the display time zone, from `?month=YYYY-MM`. */
export interface ListensMonth {
  y: number;
  m: number;
}

export function parseMonth(raw: string | undefined): ListensMonth | null {
  const match = /^(\d{4})-(\d{2})$/.exec(raw ?? "");
  if (!match) return null;
  const y = Number(match[1]);
  const m = Number(match[2]);
  return y >= 2000 && y <= 2100 && m >= 1 && m <= 12 ? { y, m } : null;
}

export function monthParam(month: ListensMonth): string {
  return `${month.y}-${String(month.m).padStart(2, "0")}`;
}

export interface ListensFilter {
  period: ListensPeriod;
  /** One local month; takes the place of `period` when set. */
  month?: ListensMonth | null;
  q?: string;
  artist?: string;
}

type Localize = (ts: number) => LocalParts;

const sameDay = (a: LocalParts, b: LocalParts) => a.y === b.y && a.m === b.m && a.d === b.d;

/** Listens inside the period only (no text or artist filter). */
export function inPeriod(
  listens: StoredListen[],
  period: ListensPeriod,
  now: number,
  localize: Localize,
): StoredListen[] {
  if (period === "all") return listens;
  if (period === "today") {
    const today = localize(now);
    // Newest first: stop at the first listen from an earlier day.
    const out: StoredListen[] = [];
    for (const l of listens) {
      if (l.ts > now) continue;
      if (!sameDay(localize(l.ts), today)) break;
      out.push(l);
    }
    return out;
  }
  const since = now - (period === "7d" ? 7 : 30) * 86_400;
  return listens.filter((l) => l.ts >= since);
}

export function filterListens(
  listens: StoredListen[],
  filter: ListensFilter,
  now: number,
  localize: Localize,
): StoredListen[] {
  const month = filter.month;
  let out = month
    ? listens.filter((l) => {
        if (l.ts > now) return false;
        const p = localize(l.ts);
        return p.y === month.y && p.m === month.m;
      })
    : inPeriod(listens, filter.period, now, localize);
  if (filter.artist) {
    const a = fold(filter.artist);
    out = out.filter((l) => fold(l.artist) === a);
  }
  const q = filter.q ? fold(filter.q) : "";
  if (q) {
    out = out.filter((l) =>
      fold(`${l.track} ${l.artist} ${l.release ?? ""}`).includes(q),
    );
  }
  return out;
}

/** Most-played artists of a list, for the artist filter. */
export function artistOptions(listens: StoredListen[], limit = 20): string[] {
  const counts = new Map<string, { name: string; n: number }>();
  for (const l of listens) {
    const k = fold(l.artist);
    const c = counts.get(k);
    if (c) c.n++;
    else counts.set(k, { name: l.artist, n: 1 });
  }
  return [...counts.values()]
    .sort((a, b) => b.n - a.n || a.name.localeCompare(b.name))
    .slice(0, limit)
    .map((c) => c.name);
}

export interface DayGroup {
  key: string;
  y: number;
  m: number;
  d: number;
  listens: StoredListen[];
}

/** Consecutive listens of the same local day, newest day first. */
export function groupByDay(listens: StoredListen[], localize: Localize): DayGroup[] {
  const groups: DayGroup[] = [];
  for (const l of listens) {
    const p = localize(l.ts);
    const key = `${p.y}-${p.m}-${p.d}`;
    const last = groups[groups.length - 1];
    if (last?.key === key) last.listens.push(l);
    else groups.push({ key, y: p.y, m: p.m, d: p.d, listens: [l] });
  }
  return groups;
}

/** Two listens further apart than this start a new session. */
export const SESSION_GAP_SECONDS = 30 * 60;
/** Assumed length of a track whose duration is unknown. */
const DEFAULT_TRACK_SECONDS = 180;

export interface SessionBlock {
  artist: string;
  artistMbid: string | null;
  tracks: Array<{ title: string; ts: number }>;
}

export interface ListeningSession {
  start: number;
  /** Start of the last track plus its duration. */
  end: number;
  trackCount: number;
  artistCount: number;
  /** Runs of consecutive tracks by the same artist, in play order. */
  blocks: SessionBlock[];
  topArtist: { name: string; mbid: string | null; count: number };
}

function trackSeconds(l: StoredListen): number {
  return l.durationMs && l.durationMs > 0 ? Math.round(l.durationMs / 1000) : DEFAULT_TRACK_SECONDS;
}

function toSession(chrono: StoredListen[]): ListeningSession {
  const blocks: SessionBlock[] = [];
  const counts = new Map<string, { name: string; mbid: string | null; count: number }>();
  for (const l of chrono) {
    const k = fold(l.artist);
    const last = blocks[blocks.length - 1];
    if (last && fold(last.artist) === k) last.tracks.push({ title: l.track, ts: l.ts });
    else
      blocks.push({
        artist: l.artist,
        artistMbid: l.artistMbids[0] ?? null,
        tracks: [{ title: l.track, ts: l.ts }],
      });
    const c = counts.get(k);
    if (c) c.count++;
    else counts.set(k, { name: l.artist, mbid: l.artistMbids[0] ?? null, count: 1 });
  }
  const first = chrono[0];
  const last = chrono[chrono.length - 1];
  const top = [...counts.values()].sort((a, b) => b.count - a.count)[0];
  return {
    start: first.ts,
    end: last.ts + trackSeconds(last),
    trackCount: chrono.length,
    artistCount: counts.size,
    blocks,
    topArtist: top,
  };
}

/**
 * Cuts a newest-first history into sessions, newest session first.
 * Only walks back while `sinceTs` allows, so the page never scans the
 * whole history for a weekly count.
 */
export function splitSessions(
  listens: StoredListen[],
  sinceTs = 0,
  gap = SESSION_GAP_SECONDS,
): ListeningSession[] {
  const sessions: ListeningSession[] = [];
  let current: StoredListen[] = [];
  for (const l of listens) {
    if (l.ts < sinceTs) break;
    const prev = current[current.length - 1];
    if (prev && prev.ts - l.ts > gap) {
      sessions.push(toSession(current.reverse()));
      current = [];
    }
    current.push(l);
  }
  if (current.length) sessions.push(toSession(current.reverse()));
  return sessions;
}

/**
 * Shapes a cached listen like a ListenBrainz listen so the shared row
 * components (cover, links, owner menu) can render it.
 */
export function storedToListen(s: StoredListen): Listen {
  return {
    listened_at: s.ts,
    ...(s.msid ? { recording_msid: s.msid } : {}),
    track_metadata: {
      track_name: s.track,
      artist_name: s.artist,
      release_name: s.release,
      additional_info: {
        ...(s.msid ? { recording_msid: s.msid } : {}),
        recording_mbid: s.recordingMbid,
        release_mbid: s.releaseMbid,
        release_group_mbid: s.releaseGroupMbid,
        artist_mbids: s.artistMbids,
        ...(s.durationMs ? { duration_ms: s.durationMs } : {}),
      },
      mbid_mapping: {
        recording_mbid: s.recordingMbid,
        release_mbid: s.releaseMbid,
        artist_mbids: s.artistMbids,
        caa_id: s.caaId,
        caa_release_mbid: s.caaReleaseMbid,
      },
    },
  };
}
