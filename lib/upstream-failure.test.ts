// Run with: npm run test:unit   (node --test, native TypeScript)
import test from "node:test";
import assert from "node:assert/strict";
import {
  describeHttpFailure,
  describeShapeMismatch,
  describeThrown,
  describeUnreadable,
  endpointLabel,
  excerpt,
  failureLogLine,
  failureOf,
  tidy,
  wasNotSent,
} from "./upstream-failure.ts";

/** The error Node's fetch threw in production on 2026-12-21 (Happy Eyeballs, no IPv6 route). */
function happyEyeballsFailure(): Error {
  const v4 = Object.assign(new Error("connect ETIMEDOUT 142.132.241.153:443"), {
    code: "ETIMEDOUT",
    syscall: "connect",
    address: "142.132.241.153",
    port: 443,
  });
  const v6 = Object.assign(
    new Error("connect ENETUNREACH 2a01:4f8:c011:f68::1:443 - Local (:::0)"),
    { code: "ENETUNREACH", syscall: "connect", address: "2a01:4f8:c011:f68::1", port: 443 },
  );
  const aggregate = Object.assign(new AggregateError([v4, v6], ""), { code: "ETIMEDOUT" });
  return new TypeError("fetch failed", { cause: aggregate });
}

test("describeThrown digs the real reason out of fetch's cause chain", () => {
  const cause = describeThrown(happyEyeballsFailure());
  assert.equal(cause.kind, "network");
  assert.equal(cause.status, null);
  assert.equal(cause.code, "ETIMEDOUT");
  assert.equal(
    cause.detail,
    "fetch failed: connect ETIMEDOUT 142.132.241.153:443; connect ENETUNREACH 2a01:4f8:c011:f68::1:443 - Local (:::0)",
  );
  assert.equal(wasNotSent(cause), true);
});

test("describeThrown tells a timeout from a connection failure", () => {
  const ours = new DOMException("The operation was aborted due to timeout", "TimeoutError");
  assert.deepEqual(describeThrown(ours), {
    kind: "timeout",
    status: null,
    code: null,
    detail: "The operation was aborted due to timeout",
  });
  const headers = new TypeError("fetch failed", {
    cause: Object.assign(new Error("Headers Timeout Error"), { code: "UND_ERR_HEADERS_TIMEOUT" }),
  });
  assert.equal(describeThrown(headers).kind, "timeout");
  assert.equal(wasNotSent(describeThrown(headers)), false);

  const dns = new TypeError("fetch failed", {
    cause: Object.assign(new Error("getaddrinfo ENOTFOUND api.listenbrainz.org"), { code: "ENOTFOUND" }),
  });
  assert.deepEqual(describeThrown(dns), {
    kind: "network",
    status: null,
    code: "ENOTFOUND",
    detail: "fetch failed: getaddrinfo ENOTFOUND api.listenbrainz.org",
  });

  // The server closed the socket mid-answer: it may have handled the request.
  const reset = new TypeError("terminated", {
    cause: Object.assign(new Error("other side closed"), { code: "UND_ERR_SOCKET" }),
  });
  assert.equal(describeThrown(reset).detail, "terminated: other side closed");
  assert.equal(wasNotSent(describeThrown(reset)), false);
});

test("describeThrown copes with odd values and circular causes", () => {
  assert.deepEqual(describeThrown("nope"), { kind: "network", status: null, code: null, detail: "nope" });
  assert.equal(describeThrown(new Error("fetch failed")).detail, "fetch failed");
  const loop = new Error("loop") as Error & { cause?: unknown };
  loop.cause = loop;
  assert.equal(describeThrown(loop).detail, "loop");
});

test("HTTP failures are sorted by status and keep ListenBrainz's own words", () => {
  const body = '{"code":500,"error":"An unknown error occured."}';
  assert.deepEqual(describeHttpFailure(500, "application/json", body), {
    kind: "server",
    status: 500,
    code: null,
    detail: 'HTTP 500: {"code":500,"error":"An unknown error occured."}',
  });
  assert.equal(describeHttpFailure(429, "application/json", "{}").kind, "rateLimited");
  assert.equal(describeHttpFailure(401, "application/json", "{}").kind, "rejected");
  assert.equal(
    describeHttpFailure(502, "text/html", "<html><head><title>502 Bad Gateway</title></head></html>").detail,
    'HTTP 502: HTML page "502 Bad Gateway"',
  );
});

test("a 2xx page of HTML is an unreadable answer, named by its title", () => {
  const page =
    '<!DOCTYPE html>\n<html lang="en"><head><meta charset="utf-8"><title>ListenBrainz is down for maintenance</title></head><body><p>Back soon</p></body></html>';
  assert.deepEqual(describeUnreadable(200, "text/html; charset=utf-8", page), {
    kind: "invalid",
    status: 200,
    code: null,
    detail: 'HTTP 200 but not JSON (text/html): HTML page "ListenBrainz is down for maintenance"',
  });
  assert.equal(
    excerpt(null, "<!doctype html><body><script>var a = 1;</script><h1>Just a moment</h1></body>"),
    "HTML page: Just a moment",
  );
  assert.equal(excerpt("application/json", "   "), "empty body");
  assert.equal(describeUnreadable(200, null, '{"payload":').detail, 'HTTP 200 but not JSON (no content type): {"payload":');
});

test("a JSON answer of the wrong shape names the fields", () => {
  const cause = describeShapeMismatch(200, [
    { path: ["payload", "listens", 0, "listened_at"], message: "expected number" },
    { path: [], message: "bad root" },
  ]);
  assert.equal(cause.kind, "invalid");
  assert.equal(
    cause.detail,
    "HTTP 200 with an unexpected JSON shape: payload.listens.0.listened_at: expected number; (root): bad root",
  );
});

test("details stay short, on one line and free of credentials", () => {
  assert.equal(tidy("a\n\tb\u0000c"), "a b c");
  assert.equal(tidy("Authorization: Token 0123abcd-4567-89ef-0123-456789abcdef refused"), "Authorization: Token [redacted] refused");
  assert.equal(tidy('{"token": "abcdefgh12345678"}'), '{"token": "[redacted]"}');
  assert.equal(tidy("x".repeat(500)).length, 320);
  assert.ok(tidy("x".repeat(500)).endsWith("…"));
});

test("endpointLabel never keeps the query string", () => {
  assert.equal(endpointLabel("get", "/user/someone/listens?count=25&max_ts=1"), "GET /user/someone/listens");
  assert.equal(
    endpointLabel("POST", "https://labs.api.listenbrainz.org/similar-artists/json?x=1"),
    "POST /similar-artists/json",
  );
});

test("failureLogLine and failureOf", () => {
  const failure = {
    service: "listenbrainz" as const,
    kind: "network" as const,
    status: null,
    code: "ETIMEDOUT",
    endpoint: "GET /user/someone/playing-now",
    detail: "fetch failed: connect ETIMEDOUT 142.132.241.153:443",
    attempts: 2,
    at: 1,
  };
  assert.equal(
    failureLogLine(failure),
    "[listenbrainz] GET /user/someone/playing-now failed (network ETIMEDOUT, 2 attempts): fetch failed: connect ETIMEDOUT 142.132.241.153:443",
  );
  assert.equal(
    failureLogLine({ ...failure, kind: "server", status: 500, code: null, attempts: 0 }),
    "[listenbrainz] GET /user/someone/playing-now failed (server HTTP 500, skipped): fetch failed: connect ETIMEDOUT 142.132.241.153:443",
  );
  assert.equal(failureOf(Object.assign(new Error("x"), { failure })), failure);
  assert.equal(failureOf(new Error("x")), null);
  assert.equal(failureOf(null), null);
});
