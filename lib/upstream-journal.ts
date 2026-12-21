/**
 * The recent failures of upstream calls, kept in memory: what the
 * status dialog ("See more") shows and what `/api/upstream-status`
 * serves. One process, one journal (`globalThis`), lost at restart on
 * purpose: it describes what is going on now, the server log keeps the
 * history.
 *
 * The same failure repeating (same reason, status, code and endpoint)
 * is one entry with a count, so a poll failing every 10 s doesn't push
 * everything else out.
 *
 * Pure (the clock is passed in) and client-safe; unit-tested.
 */
import type {
  UpstreamFailure,
  UpstreamFailureKind,
  UpstreamService,
} from "./upstream-failure.ts";

export interface JournalEntry extends UpstreamFailure {
  /** Times this failure happened; `at` is the latest, `firstAt` the first. */
  count: number;
  firstAt: number;
}

export interface JournalSnapshot {
  lastSuccessAt: number | null;
  lastFailureAt: number | null;
  /** Calls not made since the last answer because the service was paused. */
  skipped: number;
  /** Newest first. */
  entries: JournalEntry[];
}

export interface UpstreamJournal {
  failure(f: UpstreamFailure): void;
  success(service: UpstreamService, at: number): void;
  skipped(service: UpstreamService): void;
  snapshot(service: UpstreamService, now: number): JournalSnapshot;
}

/** Entries older than this are forgotten. */
export const JOURNAL_KEEP_MS = 24 * 60 * 60_000;
const MAX_ENTRIES = 60;

interface ServiceLog {
  lastSuccessAt: number | null;
  lastFailureAt: number | null;
  skipped: number;
  entries: JournalEntry[];
}

function sameFailure(a: UpstreamFailure, b: UpstreamFailure): boolean {
  return a.kind === b.kind && a.status === b.status && a.code === b.code && a.endpoint === b.endpoint;
}

export function createUpstreamJournal(): UpstreamJournal {
  const logs = new Map<UpstreamService, ServiceLog>();
  const logOf = (service: UpstreamService): ServiceLog => {
    let log = logs.get(service);
    if (!log) {
      log = { lastSuccessAt: null, lastFailureAt: null, skipped: 0, entries: [] };
      logs.set(service, log);
    }
    return log;
  };
  const prune = (log: ServiceLog, now: number) => {
    log.entries = log.entries.filter((e) => now - e.at < JOURNAL_KEEP_MS).slice(0, MAX_ENTRIES);
  };

  return {
    failure(f) {
      const log = logOf(f.service);
      if (f.kind === "rejected") {
        // A refusal is an answer: the service is up, it is our request it
        // didn't like. Listed, but it doesn't make the service "down".
        log.lastSuccessAt = Math.max(log.lastSuccessAt ?? 0, f.at);
      } else {
        log.lastFailureAt = Math.max(log.lastFailureAt ?? 0, f.at);
      }
      const index = log.entries.findIndex((e) => sameFailure(e, f));
      const previous = index === -1 ? null : log.entries.splice(index, 1)[0];
      log.entries.unshift({
        ...f,
        count: (previous?.count ?? 0) + 1,
        firstAt: previous?.firstAt ?? f.at,
      });
      prune(log, f.at);
    },
    success(service, at) {
      const log = logOf(service);
      log.lastSuccessAt = Math.max(log.lastSuccessAt ?? 0, at);
      log.skipped = 0;
    },
    skipped(service) {
      logOf(service).skipped += 1;
    },
    snapshot(service, now) {
      const log = logOf(service);
      prune(log, now);
      return {
        lastSuccessAt: log.lastSuccessAt,
        lastFailureAt: log.lastFailureAt,
        skipped: log.skipped,
        entries: log.entries.map((e) => ({ ...e })),
      };
    },
  };
}

// ─── What the interface shows ───────────────────────────────────────

/**
 * - `ok`: no failure lately.
 * - `unstable`: failures lately, but the latest call was answered.
 * - `down`: the latest call failed.
 */
export type UpstreamState = "ok" | "unstable" | "down";

/** "Lately": how long a failure keeps the service out of `ok`. */
export const RECENT_FAILURE_MS = 3 * 60_000;

export function upstreamState(s: JournalSnapshot, now: number): UpstreamState {
  if (s.lastFailureAt === null || now - s.lastFailureAt > RECENT_FAILURE_MS) return "ok";
  return s.lastSuccessAt !== null && s.lastSuccessAt >= s.lastFailureAt ? "unstable" : "down";
}

/** A failure as anyone may see it: the reason, never the technical line. */
export interface PublicFailure {
  kind: UpstreamFailureKind;
  status: number | null;
  at: number;
  firstAt: number;
  count: number;
}

/**
 * Failures that say the same thing to a reader share a key: the reason,
 * plus the HTTP status where it tells more (500 or 502, 400 or 401). A
 * call held back because the rate limit was reached has no status, yet
 * it is the same news as the 429 that closed the window.
 */
export function failureGroupKey(f: Pick<UpstreamFailure, "kind" | "status">): string {
  return f.kind === "server" || f.kind === "rejected" ? `${f.kind}|${f.status ?? ""}` : f.kind;
}

/** Entries merged by what they say, so visitors can't even count endpoints. */
export function publicFailures(entries: readonly JournalEntry[]): PublicFailure[] {
  const merged = new Map<string, PublicFailure>();
  for (const e of entries) {
    const key = failureGroupKey(e);
    const kept = merged.get(key);
    if (kept) {
      kept.status ??= e.status;
      kept.count += e.count;
      kept.at = Math.max(kept.at, e.at);
      kept.firstAt = Math.min(kept.firstAt, e.firstAt);
    } else {
      merged.set(key, { kind: e.kind, status: e.status, at: e.at, firstAt: e.firstAt, count: e.count });
    }
  }
  return [...merged.values()].sort((a, b) => b.at - a.at);
}

export interface UpstreamStatusView {
  state: UpstreamState;
  lastSuccessAt: number | null;
  lastFailureAt: number | null;
  /** Calls skipped while the service is paused after repeated failures. */
  skipped: number;
  /** True when `failures` carries the technical fields (the viewer is the owner). */
  detailed: boolean;
  failures: Array<PublicFailure | JournalEntry>;
}

/** How far back the dialog looks, and how many lines it shows. */
export const STATUS_WINDOW_MS = 60 * 60_000;
const MAX_SHOWN = 20;

export function statusView(
  s: JournalSnapshot,
  now: number,
  opts: { detailed: boolean },
): UpstreamStatusView {
  const recent = s.entries.filter((e) => now - e.at < STATUS_WINDOW_MS);
  return {
    state: upstreamState(s, now),
    lastSuccessAt: s.lastSuccessAt,
    lastFailureAt: s.lastFailureAt,
    skipped: s.skipped,
    detailed: opts.detailed,
    failures: (opts.detailed ? recent : publicFailures(recent)).slice(0, MAX_SHOWN),
  };
}

export function isDetailedFailure(f: PublicFailure | JournalEntry): f is JournalEntry {
  return typeof (f as Partial<JournalEntry>).endpoint === "string";
}

const KEY = Symbol.for("monochord.upstream-journal");
const g = globalThis as unknown as { [KEY]?: UpstreamJournal };
/** Process-wide journal shared by the route bundles and the background jobs. */
export const upstreamJournal: UpstreamJournal = (g[KEY] ??= createUpstreamJournal());
