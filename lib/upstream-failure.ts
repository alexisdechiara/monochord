/**
 * What went wrong when a call to an upstream service failed, in a form
 * the server can log, keep in its journal (`lib/upstream-journal.ts`)
 * and show: a reason anyone may see (`kind`, `status`) and a technical
 * line (`endpoint`, `code`, `detail`) kept for the owner.
 *
 * `fetch` hides the real reason of a network failure behind
 * "fetch failed": it lives in `error.cause`, often an `AggregateError`
 * with one error per address tried. `describeThrown` digs it out.
 *
 * Pure and client-safe (types are shared with the status dialog).
 */

export type UpstreamService = "listenbrainz";

export type UpstreamFailureKind =
  /** DNS, TCP or TLS: no answer ever arrived. */
  | "network"
  /** Connected, but no complete answer within our deadline. */
  | "timeout"
  /** HTTP 429. */
  | "rateLimited"
  /** HTTP 5xx. */
  | "server"
  /** An answer we can't use: HTML instead of JSON, unexpected JSON shape. */
  | "invalid"
  /** Any other HTTP 4xx. */
  | "rejected";

export interface UpstreamFailure {
  service: UpstreamService;
  kind: UpstreamFailureKind;
  /** HTTP status when the service answered, else null. */
  status: number | null;
  /** System or undici error code when it didn't (ETIMEDOUT, ENOTFOUND, …). */
  code: string | null;
  /** Method and path, without the query string: `GET /user/x/listens`. */
  endpoint: string;
  /** One technical line, as the server log has it. Owner-only. */
  detail: string;
  /** HTTP calls made before giving up (0: skipped, the service was paused). */
  attempts: number;
  /** When it failed, unix ms. */
  at: number;
}

/** The part of a failure worked out from the error itself. */
export interface FailureCause {
  kind: UpstreamFailureKind;
  status: number | null;
  code: string | null;
  detail: string;
}

const MAX_DETAIL = 320;
const MAX_EXCERPT = 180;

/** Codes meaning the connection was never established: the request was not sent. */
const NOT_SENT_CODES = new Set([
  "ECONNREFUSED",
  "ETIMEDOUT",
  "ENETUNREACH",
  "EHOSTUNREACH",
  "EADDRNOTAVAIL",
  "ENOTFOUND",
  "EAI_AGAIN",
  "UND_ERR_CONNECT_TIMEOUT",
]);

/** Codes meaning the connection worked but the answer didn't come in time. */
const SLOW_ANSWER_CODES = new Set(["UND_ERR_HEADERS_TIMEOUT", "UND_ERR_BODY_TIMEOUT"]);

/** True when a failed call can't have reached the server (safe to send again, even a write). */
export function wasNotSent(cause: Pick<FailureCause, "kind" | "code">): boolean {
  return cause.kind === "network" && cause.code !== null && NOT_SENT_CODES.has(cause.code);
}

interface ErrorLike {
  name?: unknown;
  message?: unknown;
  code?: unknown;
  cause?: unknown;
  errors?: unknown;
}

function asErrorLike(value: unknown): ErrorLike | null {
  return typeof value === "object" && value !== null ? (value as ErrorLike) : null;
}

/**
 * The errors at the bottom of a `cause` chain, one per address tried
 * for an `AggregateError`. Depth-limited: causes can be circular.
 */
function leafErrors(err: unknown, depth = 0): ErrorLike[] {
  const e = asErrorLike(err);
  if (!e || depth > 4) return [];
  if (Array.isArray(e.errors) && e.errors.length > 0) {
    return e.errors.flatMap((inner) => leafErrors(inner, depth + 1));
  }
  if (e.cause !== undefined && e.cause !== null && e.cause !== err) {
    const below = leafErrors(e.cause, depth + 1);
    if (below.length > 0) return below;
  }
  return [e];
}

function text(value: unknown): string {
  return typeof value === "string" ? value : "";
}

/** Keep a line printable, free of anything that looks like a credential, and short. */
export function tidy(line: string, max = MAX_DETAIL): string {
  const clean = line
    .replace(/\p{Cc}+/gu, " ")
    .replace(/\b(token|authorization|bearer)\b(["'\s:=]+)[\w.-]{8,}/gi, "$1$2[redacted]")
    .replace(/\s+/g, " ")
    .trim();
  return clean.length > max ? `${clean.slice(0, max - 1)}…` : clean;
}

/** A thrown `fetch` error (or a failed body read) as a failure cause. */
export function describeThrown(err: unknown): FailureCause {
  const top = asErrorLike(err);
  const name = text(top?.name);
  if (name === "TimeoutError" || name === "AbortError") {
    return {
      kind: "timeout",
      status: null,
      code: null,
      detail: tidy(text(top?.message) || "The operation timed out"),
    };
  }
  const leaves = leafErrors(err);
  const codes = [...new Set(leaves.map((l) => text(l.code)).filter(Boolean))];
  const messages = [...new Set(leaves.map((l) => text(l.message)).filter(Boolean))];
  const headline = text(top?.message);
  const causes = messages.filter((m) => m !== headline).join("; ");
  const detail = [headline, causes].filter(Boolean).join(": ") || String(err);
  const slow = codes.length > 0 && codes.every((c) => SLOW_ANSWER_CODES.has(c));
  return {
    kind: slow ? "timeout" : "network",
    status: null,
    // The first address tried says the most (the IPv6 fallback usually just isn't routed).
    code: codes[0] ?? null,
    detail: tidy(detail),
  };
}

/** What a response body says, in a few words: an HTML page's title, a JSON error, the first line. */
export function excerpt(contentType: string | null, body: string): string {
  const trimmed = body.trim();
  if (!trimmed) return "empty body";
  const looksHtml = /^<(!doctype|html|head|body)\b/i.test(trimmed) || /\bhtml\b/i.test(contentType ?? "");
  if (looksHtml) {
    const title = /<title[^>]*>([^<]*)<\/title>/i.exec(trimmed)?.[1]?.trim();
    if (title) return `HTML page "${tidy(title, 100)}"`;
    const visible = trimmed
      .replace(/<(script|style)\b[\s\S]*?<\/\1>/gi, " ")
      .replace(/<[^>]+>/g, " ");
    const words = tidy(visible, 100);
    return words ? `HTML page: ${words}` : "HTML page";
  }
  return tidy(trimmed, MAX_EXCERPT);
}

/** A non-2xx answer. */
export function describeHttpFailure(
  status: number,
  contentType: string | null,
  body: string,
): FailureCause {
  const kind: UpstreamFailureKind =
    status === 429 ? "rateLimited" : status >= 500 ? "server" : "rejected";
  return { kind, status, code: null, detail: tidy(`HTTP ${status}: ${excerpt(contentType, body)}`) };
}

/** A 2xx answer whose body isn't JSON (a maintenance or challenge page, a truncated body). */
export function describeUnreadable(
  status: number,
  contentType: string | null,
  body: string,
): FailureCause {
  const type = contentType?.split(";")[0]?.trim() || "no content type";
  return {
    kind: "invalid",
    status,
    code: null,
    detail: tidy(`HTTP ${status} but not JSON (${type}): ${excerpt(contentType, body)}`),
  };
}

/** JSON that parsed but doesn't have the shape the caller expects. */
export function describeShapeMismatch(
  status: number,
  issues: ReadonlyArray<{ path: ReadonlyArray<PropertyKey>; message: string }>,
): FailureCause {
  const first = issues
    .slice(0, 3)
    .map((i) => `${i.path.map(String).join(".") || "(root)"}: ${i.message}`)
    .join("; ");
  return {
    kind: "invalid",
    status,
    code: null,
    detail: tidy(`HTTP ${status} with an unexpected JSON shape: ${first || "no detail"}`),
  };
}

/** `GET /user/x/listens`: the method and the path, never the query string. */
export function endpointLabel(method: string, pathOrUrl: string): string {
  let path = pathOrUrl;
  try {
    if (/^https?:\/\//i.test(pathOrUrl)) path = new URL(pathOrUrl).pathname;
  } catch {
    // Not a URL: use it as given.
  }
  const q = path.indexOf("?");
  return `${method.toUpperCase()} ${q === -1 ? path : path.slice(0, q)}`;
}

/** The line written to the server log for a failure. */
export function failureLogLine(f: UpstreamFailure): string {
  const what = [f.kind, f.status ? `HTTP ${f.status}` : null, f.code].filter(Boolean).join(" ");
  const tries = f.attempts === 0 ? "skipped" : f.attempts === 1 ? "1 attempt" : `${f.attempts} attempts`;
  return `[${f.service}] ${f.endpoint} failed (${what}, ${tries}): ${f.detail}`;
}

/** Duck-typed: the failure carried by an upstream client error, if any. */
export function failureOf(err: unknown): UpstreamFailure | null {
  const f = (err as { failure?: unknown } | null)?.failure;
  if (typeof f !== "object" || f === null) return null;
  const candidate = f as Partial<UpstreamFailure>;
  return typeof candidate.kind === "string" && typeof candidate.endpoint === "string"
    ? (candidate as UpstreamFailure)
    : null;
}
