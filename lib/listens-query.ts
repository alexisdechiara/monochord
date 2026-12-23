/**
 * Pure helpers for the /listens page: filter the cached history by
 * period, text, artist and genre, and group it by local day (sessions are in
 * `listen-journal.ts`). No I/O, so the rules are unit-tested.
 */
import type { StoredListen } from "./listen-history-core.ts";
import type { LocalParts } from "./overview-stats.ts";
import type { Listen } from "./clients/listenbrainz.ts";

export const LISTENS_PERIODS = ["today", "7d", "30d", "365d", "all"] as const;
/** The ones with a button; "today" comes from the AI search and old links. */
export const PERIOD_BUTTONS = ["7d", "30d", "365d", "all"] as const satisfies readonly ListensPeriod[];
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

export const LISTENS_VIEWS = ["sessions", "list"] as const;
export type ListensView = (typeof LISTENS_VIEWS)[number];

export interface ListensFilter {
  period: ListensPeriod;
  /** One local month; takes the place of `period` when set. */
  month?: ListensMonth | null;
  q?: string;
  artist?: string;
  genre?: string;
  /** Genres by artist, needed for `genre`: see `genreIndex()`. */
  genres?: GenreIndex;
}

/** Genres of an artist, by MBID and by folded name (for listens without an MBID). */
export type GenreIndex = ReadonlyMap<string, readonly string[]>;

export function genreIndex(
  artists: Iterable<{ id: string; name: string; genres: readonly string[] }>,
): GenreIndex {
  const out = new Map<string, readonly string[]>();
  for (const a of artists) {
    if (a.genres.length === 0) continue;
    out.set(a.id, a.genres);
    const name = fold(a.name);
    if (!out.has(name)) out.set(name, a.genres);
  }
  return out;
}

/** The genres of a listen's artists. Empty when none is known. */
export function listenGenres(l: StoredListen, index: GenreIndex): readonly string[] {
  const known = l.artistMbids.flatMap((id) => index.get(id) ?? []);
  return known.length ? [...new Set(known)] : (index.get(fold(l.artist)) ?? []);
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
  const since = now - Number.parseInt(period, 10) * 86_400;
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
  const { genre, genres } = filter;
  if (genre) out = genres ? out.filter((l) => listenGenres(l, genres).includes(genre)) : [];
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

/** Genres of a list, most listened first, for the genre filter. */
export function genreOptions(listens: StoredListen[], index: GenreIndex, limit = 30): string[] {
  const counts = new Map<string, number>();
  for (const l of listens) {
    for (const genre of listenGenres(l, index)) counts.set(genre, (counts.get(genre) ?? 0) + 1);
  }
  return [...counts]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, limit)
    .map(([genre]) => genre);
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

/** Length of a listen's track, assumed when it is unknown. */
export function trackSeconds(l: StoredListen): number {
  return l.durationMs && l.durationMs > 0 ? Math.round(l.durationMs / 1000) : DEFAULT_TRACK_SECONDS;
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
