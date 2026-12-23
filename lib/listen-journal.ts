/**
 * Pure helpers for the "by session" view of /listens: the history cut
 * into sessions, grouped by day and paged without ever cutting a day,
 * runs of one album folded into one line, and the listens per month.
 * No I/O, so the rules are unit-tested.
 */
import type { StoredListen } from "./listen-history-core.ts";
import { fold, SESSION_GAP_SECONDS, trackSeconds, type ListensMonth } from "./listens-query.ts";
import type { LocalParts } from "./overview-stats.ts";

type Localize = (ts: number) => LocalParts;

export interface JournalSession {
  start: number;
  /** Start of the last track plus its duration. */
  end: number;
  /** Local hour of the start: names the session ("This morning"). */
  startHour: number;
  /** Newest first, like the history. */
  listens: StoredListen[];
}

export interface JournalDay {
  key: string;
  y: number;
  m: number;
  d: number;
  /** Newest first. A session past midnight belongs to the day it began. */
  sessions: JournalSession[];
  listenCount: number;
  /** Length of the day's sessions added up, in seconds. */
  seconds: number;
}

/** Newest-first listens to days of sessions, newest first. */
export function journalDays(
  listens: StoredListen[],
  localize: Localize,
  gap = SESSION_GAP_SECONDS,
): JournalDay[] {
  const days: JournalDay[] = [];
  let current: StoredListen[] = [];
  const close = () => {
    if (!current.length) return;
    const newest = current[0];
    const start = current[current.length - 1].ts;
    const p = localize(start);
    const session = { start, end: newest.ts + trackSeconds(newest), startHour: p.h, listens: current };
    const key = `${p.y}-${p.m}-${p.d}`;
    let day = days[days.length - 1];
    if (day?.key !== key) {
      day = { key, y: p.y, m: p.m, d: p.d, sessions: [], listenCount: 0, seconds: 0 };
      days.push(day);
    }
    day.sessions.push(session);
    day.listenCount += current.length;
    day.seconds += session.end - session.start;
    current = [];
  };
  for (const l of listens) {
    const prev = current[current.length - 1];
    if (prev && prev.ts - l.ts > gap) close();
    current.push(l);
  }
  close();
  return days;
}

/** Whole days per page: a page ends with the day that reaches `minListens`. */
export function pageDays(days: JournalDay[], minListens: number): JournalDay[][] {
  const pages: JournalDay[][] = [];
  let page: JournalDay[] = [];
  let count = 0;
  for (const day of days) {
    page.push(day);
    count += day.listenCount;
    if (count >= minListens) {
      pages.push(page);
      page = [];
      count = 0;
    }
  }
  if (page.length) pages.push(page);
  return pages;
}

export type SessionItem =
  | { kind: "track"; listens: [StoredListen] }
  | { kind: "album"; release: string; artist: string | null; seconds: number; listens: StoredListen[] };

/** Different tracks in a row from which a run of one album is one line. */
export const ALBUM_RUN_MIN = 4;

function sameAlbum(a: StoredListen, b: StoredListen): boolean {
  if (!a.release || !b.release) return false;
  if (a.releaseGroupMbid && b.releaseGroupMbid) return a.releaseGroupMbid === b.releaseGroupMbid;
  return fold(a.release) === fold(b.release) && fold(a.artist) === fold(b.artist);
}

/** A session's lines, newest first, with runs of one album folded. */
export function sessionItems(listens: StoredListen[]): SessionItem[] {
  const items: SessionItem[] = [];
  for (let i = 0; i < listens.length; ) {
    let j = i + 1;
    while (j < listens.length && sameAlbum(listens[j - 1], listens[j])) j++;
    const run = listens.slice(i, j);
    if (new Set(run.map((l) => fold(l.track))).size >= ALBUM_RUN_MIN) {
      const oneArtist = run.every((l) => fold(l.artist) === fold(run[0].artist));
      items.push({
        kind: "album",
        release: run[0].release!,
        artist: oneArtist ? run[0].artist : null,
        seconds: run[0].ts + trackSeconds(run[0]) - run[run.length - 1].ts,
        listens: run,
      });
    } else {
      for (const l of run) items.push({ kind: "track", listens: [l] });
    }
    i = j;
  }
  return items;
}

/** Lines shown before "See the N others". */
export const SESSION_ITEMS_SHOWN = 3;

/**
 * Splits the lines. Album runs always show, so the folded view keeps the
 * ones `rest` holds; one or two hidden tracks aren't worth a button.
 */
export function foldSession(items: SessionItem[]): {
  shown: SessionItem[];
  rest: SessionItem[];
  hiddenTracks: number;
} {
  const rest = items.slice(SESSION_ITEMS_SHOWN);
  const hiddenTracks = rest.filter((item) => item.kind === "track").length;
  if (hiddenTracks <= 2) return { shown: items, rest: [], hiddenTracks: 0 };
  return { shown: items.slice(0, SESSION_ITEMS_SHOWN), rest, hiddenTracks };
}

/** The newest listen of each different album, for the session's covers. */
export function sessionCovers(listens: StoredListen[], limit = 5): StoredListen[] {
  const seen = new Set<string>();
  const out: StoredListen[] = [];
  for (const l of listens) {
    const key = fold(`${l.artist} ${l.release ?? l.track}`);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(l);
    if (out.length === limit) break;
  }
  return out;
}

export interface JournalYear {
  y: number;
  count: number;
  months: Array<ListensMonth & { count: number }>;
}

/** Listens per local month, newest first; empty months are left out. */
export function journalMonths(listens: StoredListen[], localize: Localize): JournalYear[] {
  const years: JournalYear[] = [];
  for (const l of listens) {
    const { y, m } = localize(l.ts);
    let year = years[years.length - 1];
    if (year?.y !== y) years.push((year = { y, count: 0, months: [] }));
    let month = year.months[year.months.length - 1];
    if (month?.m !== m) year.months.push((month = { y, m, count: 0 }));
    year.count++;
    month.count++;
  }
  return years;
}

/** Whole hours and minutes of a length of time, one minute at least. */
export function spanParts(seconds: number): { h: number; min: number } {
  const minutes = Math.max(1, Math.round(seconds / 60));
  return { h: Math.floor(minutes / 60), min: minutes % 60 };
}

/** Fewer tracks than this don't deserve a card with a title. */
export const SESSION_MIN_TRACKS = 3;

export type DayBlock = { kind: "session"; session: JournalSession } | { kind: "loose"; listens: StoredListen[] };

/** A day's cards: real sessions, and stray listens gathered between them. */
export function dayBlocks(sessions: JournalSession[]): DayBlock[] {
  const blocks: DayBlock[] = [];
  for (const session of sessions) {
    const last = blocks[blocks.length - 1];
    if (session.listens.length >= SESSION_MIN_TRACKS) blocks.push({ kind: "session", session });
    else if (last?.kind === "loose") last.listens.push(...session.listens);
    else blocks.push({ kind: "loose", listens: [...session.listens] });
  }
  return blocks;
}
