/**
 * One call to an upstream JSON API, made the way a considerate client
 * makes it. Everything a call needs beyond `fetch` is here, so it is the
 * same for every endpoint and can be tested with a fake `fetch`:
 *
 * - **Through the gate** (`lib/upstream-gate.ts`): a few calls at a time,
 *   the service's rate limit, a pause when it is down.
 * - **One budget** for the whole thing: the wait at the gate, the call
 *   and a possible second try all fit in `budgetMs`, so a page never
 *   waits longer than that for an answer.
 * - **The answer is read as text first.** A page of HTML sent with a 200
 *   (a gateway's maintenance or challenge page) is then an `invalid`
 *   failure with a readable excerpt, instead of a JSON syntax error.
 * - **At most one more try**, only when it can help and can't hurt:
 *   `safe` (a read) tries again after a network error, a 5xx or an
 *   unreadable answer; `unsent` (a write) only when the request provably
 *   never left (connection refused, DNS, connect timeout), so nothing is
 *   ever submitted twice; `never` doesn't. A call that ran out of time is
 *   never repeated: a service that slow doesn't need the extra load.
 * - **Every failure is kept**: described by `lib/upstream-failure.ts`,
 *   written once to the server log and to the journal
 *   (`lib/upstream-journal.ts`), and thrown as an `UpstreamCallError`
 *   carrying it. A call that wasn't even sent because the service is
 *   paused is only counted, so an outage doesn't flood the log.
 *
 * Pure: `fetch`, the gate, the journal, the clock and the sleep are
 * passed in. Unit-tested.
 */
import type { Lane } from "./rate-queue.ts";
import {
  describeHttpFailure,
  describeShapeMismatch,
  describeThrown,
  describeUnreadable,
  endpointLabel,
  failureLogLine,
  tidy,
  wasNotSent,
  type FailureCause,
  type UpstreamFailure,
  type UpstreamService,
} from "./upstream-failure.ts";
import {
  refusalOf,
  type GatePass,
  type GateRefusal,
  type GateReport,
  type UpstreamGate,
} from "./upstream-gate.ts";
import type { UpstreamJournal } from "./upstream-journal.ts";

export type RetryPolicy = "safe" | "unsent" | "never";

export type ShapeResult<T> =
  | { ok: true; value: T }
  | { ok: false; issues: ReadonlyArray<{ path: ReadonlyArray<PropertyKey>; message: string }> };

export interface UpstreamCall<T> {
  service: UpstreamService;
  method: "GET" | "POST";
  url: string;
  headers?: Record<string, string>;
  body?: string;
  /** Calls made for a visitor go before background work. */
  lane: Lane;
  /** Everything must fit in this: the wait at the gate, the call, a second try. */
  budgetMs: number;
  /** Longest a single HTTP call may take (default 10 s). */
  attemptMs?: number;
  retry: RetryPolicy;
  /**
   * Non-2xx statuses that are answers for this endpoint, not failures
   * (404: nothing by that name). They come back with `value: undefined`.
   */
  answers?: readonly number[];
  /** Checks the JSON of a 2xx answer and turns it into `T`. */
  shape: (json: unknown) => ShapeResult<T>;
}

export interface UpstreamAnswer<T> {
  status: number;
  /** The checked body of a 2xx answer; undefined for 204 and for `answers` statuses. */
  value: T | undefined;
  /** The body as it was sent (callers that cache keep this, and parse it per reader). */
  text: string;
}

export class UpstreamCallError extends Error {
  readonly failure: UpstreamFailure;
  constructor(failure: UpstreamFailure) {
    super(failure.detail);
    this.name = "UpstreamCallError";
    this.failure = failure;
  }
}

export interface TransportDeps {
  fetch: (url: string, init: RequestInit) => Promise<Response>;
  gate: UpstreamGate;
  journal: UpstreamJournal;
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
  timeoutSignal?: (ms: number) => AbortSignal;
  log?: (line: string) => void;
}

const MAX_ATTEMPTS = 2;
const RETRY_PAUSE_MS = 300;
const DEFAULT_ATTEMPT_MS = 10_000;
/** Not worth starting a call, or a second try, with less than this left. */
const MIN_CALL_MS = 1_500;

/** `X-RateLimit-Remaining` and `X-RateLimit-Reset-In` (seconds), or `Retry-After`. */
export function readRateHeaders(headers: { get(name: string): string | null }): {
  remaining: number | null;
  resetInMs: number | null;
} {
  const number = (name: string): number | null => {
    const raw = headers.get(name);
    if (raw === null || raw.trim() === "") return null;
    const n = Number(raw);
    return Number.isFinite(n) && n >= 0 ? n : null;
  };
  const resetIn = number("x-ratelimit-reset-in") ?? number("retry-after");
  return {
    remaining: number("x-ratelimit-remaining"),
    resetInMs: resetIn === null ? null : Math.round(resetIn * 1000),
  };
}

function seconds(ms: number): string {
  return `${Math.max(1, Math.round(ms / 1000))} s`;
}

/** What to say about a call the gate turned away before it was made. */
function refusalCause(refusal: GateRefusal, journal: UpstreamJournal, service: UpstreamService, now: number): FailureCause {
  if (refusal.reason === "rateLimited") {
    return {
      kind: "rateLimited",
      status: null,
      code: null,
      detail: `not sent: the rate limit window reopens in ${seconds(refusal.retryInMs)}`,
    };
  }
  if (refusal.reason === "busy") {
    return {
      kind: "timeout",
      status: null,
      code: "GATE_BUSY",
      detail: "not sent: too many calls to this service were already waiting",
    };
  }
  // Paused: the reason is the failure that caused the pause.
  const last = journal.snapshot(service, now).entries.find((e) => e.kind !== "rejected");
  return {
    kind: last?.kind ?? "network",
    status: last?.status ?? null,
    code: last?.code ?? null,
    detail: tidy(
      `not sent: paused for ${seconds(refusal.retryInMs)} after repeated failures` +
        (last ? ` (last one: ${last.detail})` : ""),
    ),
  };
}

type Attempt<T> =
  | { answer: UpstreamAnswer<T> }
  | { cause: FailureCause; again: boolean };

async function attempt<T>(
  deps: TransportDeps,
  call: UpstreamCall<T>,
  pass: GatePass,
  timeoutMs: number,
): Promise<Attempt<T>> {
  const timeoutSignal = deps.timeoutSignal ?? ((ms: number) => AbortSignal.timeout(ms));
  let report: GateReport = { outcome: "failed" };
  try {
    const res = await deps.fetch(call.url, {
      method: call.method,
      headers: call.headers,
      body: call.body,
      // Never Next's data cache: it keeps any 200, an error page included.
      cache: "no-store",
      signal: timeoutSignal(timeoutMs),
    });
    const text = await res.text();
    const rate = readRateHeaders(res.headers);
    const type = res.headers.get("content-type");

    if (res.status === 429) {
      report = { outcome: "answered", limited: true, ...rate };
      return { cause: describeHttpFailure(res.status, type, text), again: false };
    }
    if (res.status === 204 || call.answers?.includes(res.status)) {
      report = { outcome: "ok", ...rate };
      return { answer: { status: res.status, value: undefined, text } };
    }
    if (!res.ok) {
      const down = res.status >= 500;
      report = { outcome: down ? "failed" : "answered", ...rate };
      return { cause: describeHttpFailure(res.status, type, text), again: down };
    }
    let json: unknown;
    try {
      json = JSON.parse(text);
    } catch {
      report = { outcome: "failed", ...rate };
      return { cause: describeUnreadable(res.status, type, text), again: true };
    }
    const shaped = call.shape(json);
    if (!shaped.ok) {
      // The service is up and consistent: asking again gives the same answer.
      report = { outcome: "answered", ...rate };
      return { cause: describeShapeMismatch(res.status, shaped.issues), again: false };
    }
    report = { outcome: "ok", ...rate };
    return { answer: { status: res.status, value: shaped.value, text } };
  } catch (err) {
    const cause = describeThrown(err);
    if (cause.kind !== "timeout") return { cause, again: true };
    const detail = tidy(`no complete answer after ${seconds(timeoutMs)} (${cause.detail})`);
    return { cause: { ...cause, detail }, again: false };
  } finally {
    pass.done(report);
  }
}

function mayRetry(policy: RetryPolicy, cause: FailureCause): boolean {
  if (policy === "never") return false;
  if (policy === "unsent") return wasNotSent(cause);
  return true;
}

export async function upstreamCall<T>(deps: TransportDeps, call: UpstreamCall<T>): Promise<UpstreamAnswer<T>> {
  const now = deps.now ?? Date.now;
  const sleep = deps.sleep ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));
  const log = deps.log ?? ((line: string) => console.warn(line));
  const deadline = now() + call.budgetMs;
  const endpoint = endpointLabel(call.method, call.url);
  let attempts = 0;
  let seen: FailureCause | null = null;

  const fail = (cause: FailureCause, counted = true): never => {
    const failure: UpstreamFailure = { service: call.service, ...cause, endpoint, attempts, at: now() };
    if (counted) {
      deps.journal.failure(failure);
      log(failureLogLine(failure));
    } else {
      deps.journal.skipped(call.service);
    }
    throw new UpstreamCallError(failure);
  };

  for (;;) {
    let pass: GatePass;
    try {
      pass = await deps.gate.enter(call.lane, Math.max(0, deadline - now() - MIN_CALL_MS));
    } catch (err) {
      const refusal = refusalOf(err);
      if (!refusal) throw err;
      // A second try the gate turned away: report the failure we did see.
      if (seen) return fail(seen);
      return fail(refusalCause(refusal, deps.journal, call.service, now()), refusal.reason !== "paused");
    }
    attempts += 1;
    const timeoutMs = Math.max(MIN_CALL_MS, Math.min(deadline - now(), call.attemptMs ?? DEFAULT_ATTEMPT_MS));
    const result = await attempt(deps, call, pass, timeoutMs);
    if ("answer" in result) {
      deps.journal.success(call.service, now());
      return result.answer;
    }
    seen = result.cause;
    const again =
      result.again &&
      attempts < MAX_ATTEMPTS &&
      mayRetry(call.retry, seen) &&
      deadline - now() >= RETRY_PAUSE_MS + MIN_CALL_MS;
    if (!again) return fail(seen);
    await sleep(RETRY_PAUSE_MS);
  }
}
