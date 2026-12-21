import { test } from "node:test";
import assert from "node:assert/strict";
import { createUpstreamGate } from "./upstream-gate.ts";
import { createUpstreamJournal } from "./upstream-journal.ts";
import {
  readRateHeaders,
  upstreamCall,
  UpstreamCallError,
  type ShapeResult,
  type UpstreamCall,
} from "./upstream-request.ts";

type Responder = (url: string, init: RequestInit) => Response | Promise<Response>;

function harness(responders: Responder[]) {
  let t = 1_800_000_000_000;
  const sleeps: number[] = [];
  const logs: string[] = [];
  const timeouts: number[] = [];
  const requests: { url: string; init: RequestInit }[] = [];
  const journal = createUpstreamJournal();
  const gate = createUpstreamGate({
    maxConcurrent: 4,
    backgroundSpacingMs: 1_000,
    maxWaiting: { foreground: 10, background: 10 },
    breakerThreshold: 4,
    breakerOpenMs: 15_000,
    breakerMaxMs: 120_000,
    foregroundRateWaitMs: 2_000,
    now: () => t,
    setTimer: () => undefined,
  });
  const deps = {
    fetch: async (url: string, init: RequestInit) => {
      requests.push({ url, init });
      const next = responders.shift();
      if (!next) throw new Error("no more responses planned");
      return next(url, init);
    },
    gate,
    journal,
    now: () => t,
    sleep: async (ms: number) => {
      sleeps.push(ms);
      t += ms;
    },
    timeoutSignal: (ms: number) => {
      timeouts.push(ms);
      return new AbortController().signal;
    },
    log: (line: string) => logs.push(line),
  };
  return {
    deps,
    gate,
    journal,
    requests,
    sleeps,
    logs,
    timeouts,
    advance: (ms: number) => {
      t += ms;
    },
    snapshot: () => journal.snapshot("listenbrainz", t),
  };
}

const shapeCount = (json: unknown): ShapeResult<{ count: number }> => {
  const count = (json as { count?: unknown } | null)?.count;
  return typeof count === "number"
    ? { ok: true, value: { count } }
    : { ok: false, issues: [{ path: ["count"], message: "expected number" }] };
};

function read(over: Partial<UpstreamCall<{ count: number }>> = {}): UpstreamCall<{ count: number }> {
  return {
    service: "listenbrainz",
    method: "GET",
    url: "https://api.example.test/1/user/someone/listens?count=20",
    headers: { "User-Agent": "test" },
    lane: "foreground",
    budgetMs: 10_000,
    retry: "safe",
    shape: shapeCount,
    ...over,
  };
}

const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", ...headers } });

const html = (title: string, status = 200) =>
  new Response(`<!DOCTYPE html><html><head><title>${title}</title></head><body><h1>${title}</h1></body></html>`, {
    status,
    headers: { "content-type": "text/html; charset=utf-8" },
  });

/** What Node's fetch throws when no address could be reached. */
function connectFailure(code: string): TypeError {
  const inner = Object.assign(new Error(`connect ${code} 203.0.113.7:443`), { code });
  return new TypeError("fetch failed", { cause: new AggregateError([inner], "") });
}

async function failureOfCall(p: Promise<unknown>) {
  try {
    await p;
  } catch (err) {
    assert.ok(err instanceof UpstreamCallError, `expected an UpstreamCallError, got ${String(err)}`);
    return err.failure;
  }
  assert.fail("expected the call to fail");
}

test("a JSON answer comes back checked, and never through a cache", async () => {
  const h = harness([() => json({ count: 3 })]);
  const answer = await upstreamCall(h.deps, read());
  assert.deepEqual(answer, { status: 200, value: { count: 3 }, text: '{"count":3}' });
  assert.equal(h.requests.length, 1);
  assert.equal(h.requests[0].init.cache, "no-store");
  assert.equal(h.requests[0].init.method, "GET");
  assert.deepEqual(h.timeouts, [10_000]);
  assert.equal(h.snapshot().entries.length, 0);
  assert.notEqual(h.snapshot().lastSuccessAt, null);
  assert.equal(h.gate.stats().inFlight, 0);
});

test("204 and the statuses a caller expects are answers, not failures", async () => {
  const h = harness([
    () => new Response(null, { status: 204 }),
    () => json({ error: "nothing playing" }, 404),
    () => json({ code: 404, error: "no such user" }, 404),
  ]);
  assert.deepEqual(await upstreamCall(h.deps, read()), { status: 204, value: undefined, text: "" });
  assert.deepEqual(await upstreamCall(h.deps, read({ answers: [404] })), {
    status: 404,
    value: undefined,
    text: '{"error":"nothing playing"}',
  });
  assert.equal(h.logs.length, 0);

  // Not expected: a refusal, reported once, never tried again.
  const f = await failureOfCall(upstreamCall(h.deps, read()));
  assert.equal(f.kind, "rejected");
  assert.equal(f.status, 404);
  assert.equal(f.attempts, 1);
  assert.match(f.detail, /HTTP 404: .*no such user/);
  assert.equal(h.requests.length, 3);
});

test("a connection that fails once is tried again, quietly", async () => {
  const h = harness([
    () => {
      throw connectFailure("ETIMEDOUT");
    },
    () => json({ count: 7 }),
  ]);
  const answer = await upstreamCall(h.deps, read());
  assert.equal(answer.value?.count, 7);
  assert.deepEqual(h.sleeps, [300]);
  assert.equal(h.logs.length, 0);
  assert.equal(h.snapshot().entries.length, 0);
  assert.equal(h.gate.stats().inFlight, 0);
});

test("after the second failure the real reason is logged, kept and thrown", async () => {
  const h = harness([
    () => {
      throw connectFailure("ETIMEDOUT");
    },
    () => {
      throw connectFailure("ETIMEDOUT");
    },
  ]);
  const f = await failureOfCall(upstreamCall(h.deps, read()));
  assert.equal(f.kind, "network");
  assert.equal(f.code, "ETIMEDOUT");
  assert.equal(f.status, null);
  assert.equal(f.attempts, 2);
  assert.equal(f.endpoint, "GET /1/user/someone/listens");
  assert.match(f.detail, /fetch failed: connect ETIMEDOUT 203\.0\.113\.7:443/);
  assert.equal(h.logs.length, 1);
  assert.match(h.logs[0], /^\[listenbrainz\] GET \/1\/user\/someone\/listens failed \(network ETIMEDOUT, 2 attempts\)/);
  const snap = h.snapshot();
  assert.equal(snap.entries.length, 1);
  assert.equal(snap.entries[0].count, 1);
  assert.equal(h.gate.stats().inFlight, 0);
  assert.equal(h.gate.stats().consecutiveFailures, 2);
});

test("an HTML page sent with a 200 is an unusable answer, with a readable excerpt", async () => {
  const h = harness([() => html("Checking your browser"), () => html("Checking your browser")]);
  const f = await failureOfCall(upstreamCall(h.deps, read()));
  assert.equal(f.kind, "invalid");
  assert.equal(f.status, 200);
  assert.equal(f.attempts, 2);
  assert.match(f.detail, /HTTP 200 but not JSON \(text\/html\)/);
  assert.match(f.detail, /Checking your browser/);
});

test("JSON of the wrong shape isn't asked for twice", async () => {
  const h = harness([() => json({ total: 3 })]);
  const f = await failureOfCall(upstreamCall(h.deps, read()));
  assert.equal(f.kind, "invalid");
  assert.equal(f.attempts, 1);
  assert.match(f.detail, /unexpected JSON shape: count: expected number/);
  // The service answered: that isn't counted against it.
  assert.equal(h.gate.stats().consecutiveFailures, 0);
});

test("a 5xx on a read is tried once more", async () => {
  const h = harness([() => json({ code: 500, error: "An unknown error occured." }, 500), () => json({ count: 1 })]);
  assert.equal((await upstreamCall(h.deps, read())).value?.count, 1);
  assert.equal(h.requests.length, 2);
});

test("a write is only sent again when the first one provably never left", async () => {
  const write = (retry: UpstreamCall<{ count: number }>["retry"] = "unsent") =>
    read({ method: "POST", url: "https://api.example.test/1/submit-listens", body: "{}", retry });

  const server = harness([() => json({ code: 500, error: "boom" }, 500)]);
  assert.equal((await failureOfCall(upstreamCall(server.deps, write()))).attempts, 1);

  const reset = harness([
    () => {
      throw connectFailure("ECONNRESET");
    },
  ]);
  assert.equal((await failureOfCall(upstreamCall(reset.deps, write()))).attempts, 1);

  const dns = harness([
    () => {
      throw connectFailure("ENOTFOUND");
    },
    () => json({ count: 0 }),
  ]);
  assert.equal((await upstreamCall(dns.deps, write())).status, 200);
  assert.equal(dns.requests.length, 2);
  assert.equal(dns.requests[1].init.body, "{}");

  const never = harness([
    () => {
      throw connectFailure("ENOTFOUND");
    },
  ]);
  assert.equal((await failureOfCall(upstreamCall(never.deps, write("never")))).attempts, 1);
});

test("a timeout is told apart from a network failure, and isn't tried again", async () => {
  const h = harness([]);
  h.deps.fetch = async () => {
    h.advance(8_000);
    throw new DOMException("The operation was aborted due to timeout", "TimeoutError");
  };
  // Plenty of budget left: the service is slow, a second call would only add to it.
  const f = await failureOfCall(upstreamCall(h.deps, read({ budgetMs: 30_000, attemptMs: 8_000 })));
  assert.equal(f.kind, "timeout");
  assert.equal(f.detail, "no complete answer after 8 s (The operation was aborted due to timeout)");
  assert.equal(f.attempts, 1);
  assert.deepEqual(h.sleeps, []);
});

test("each try gets what is left of the budget, capped per call", async () => {
  const h = harness([]);
  let n = 0;
  h.deps.fetch = async () => {
    n += 1;
    h.advance(6_000);
    throw connectFailure("ECONNREFUSED");
  };
  const f = await failureOfCall(upstreamCall(h.deps, read({ budgetMs: 30_000, lane: "background", attemptMs: 10_000 })));
  assert.equal(n, 2);
  assert.equal(f.attempts, 2);
  assert.deepEqual(h.timeouts, [10_000, 10_000]);

  const short = harness([]);
  short.deps.fetch = async () => {
    short.advance(4_000);
    throw connectFailure("ECONNREFUSED");
  };
  await failureOfCall(upstreamCall(short.deps, read({ budgetMs: 10_000 })));
  assert.deepEqual(short.timeouts, [10_000, 5_700]);
});

test("a 429 closes the window: the next call isn't sent, and says why", async () => {
  const h = harness([() => json({ code: 429, error: "Too many requests" }, 429, { "x-ratelimit-reset-in": "8" })]);
  const first = await failureOfCall(upstreamCall(h.deps, read()));
  assert.equal(first.kind, "rateLimited");
  assert.equal(first.status, 429);
  assert.equal(first.attempts, 1);

  const second = await failureOfCall(upstreamCall(h.deps, read({ url: "https://api.example.test/1/user/someone/playing-now" })));
  assert.equal(second.kind, "rateLimited");
  assert.equal(second.attempts, 0);
  assert.match(second.detail, /not sent: the rate limit window reopens in 8 s/);
  assert.equal(h.requests.length, 1);
  // Being rate-limited isn't the service being down.
  assert.equal(h.gate.stats().consecutiveFailures, 0);
});

test("when the service says no calls are left, the gate waits for the window", async () => {
  const h = harness([
    () => json({ count: 1 }, 200, { "x-ratelimit-remaining": "0", "x-ratelimit-reset-in": "30" }),
  ]);
  await upstreamCall(h.deps, read());
  assert.equal(h.gate.stats().limitedForMs, 30_000);
});

test("while the service is paused, calls aren't sent and aren't logged one by one", async () => {
  const down: Responder = () => json({ code: 503, error: "Service Unavailable" }, 503);
  const h = harness([down, down, down, down]);
  await failureOfCall(upstreamCall(h.deps, read()));
  await failureOfCall(upstreamCall(h.deps, read()));
  assert.equal(h.requests.length, 4);
  assert.equal(h.logs.length, 2);

  const skipped = await failureOfCall(upstreamCall(h.deps, read({ url: "https://api.example.test/1/user/someone/playing-now" })));
  assert.equal(h.requests.length, 4);
  assert.equal(h.logs.length, 2);
  assert.equal(skipped.attempts, 0);
  // It carries the reason of the outage, so the page can say what is wrong.
  assert.equal(skipped.kind, "server");
  assert.equal(skipped.status, 503);
  assert.match(skipped.detail, /^not sent: paused for 15 s after repeated failures \(last one: HTTP 503/);
  assert.equal(h.snapshot().skipped, 1);
  assert.equal(h.snapshot().entries.length, 1);

  // After the pause one call goes out; its answer reopens everything.
  h.advance(15_000);
  h.deps.fetch = async () => json({ count: 9 });
  assert.equal((await upstreamCall(h.deps, read())).value?.count, 9);
  assert.equal(h.snapshot().skipped, 0);
  assert.equal(h.gate.stats().consecutiveFailures, 0);
});

test("a refusal from another copy of the gate module is still a refusal", async () => {
  // Next bundles these modules more than once while the gate is shared,
  // so its error can come from a class this copy has never seen.
  class ForeignRefusal extends Error {
    refusal = { reason: "paused", retryInMs: 9_000 };
  }
  const h = harness([]);
  h.deps.gate = { ...h.gate, enter: () => Promise.reject(new ForeignRefusal("upstream gate: paused")) };
  const failure = await failureOfCall(upstreamCall(h.deps, read()));
  assert.equal(failure.attempts, 0);
  assert.match(failure.detail, /^not sent: paused for 9 s/);

  // Anything else the gate throws is a bug, not a failure of the service.
  h.deps.gate = { ...h.gate, enter: () => Promise.reject(new Error("boom")) };
  await assert.rejects(upstreamCall(h.deps, read()), /boom/);
});

test("reads the rate-limit headers, ignoring nonsense", () => {
  const headers = (h: Record<string, string>) => new Headers(h);
  assert.deepEqual(readRateHeaders(headers({ "X-RateLimit-Remaining": "12", "X-RateLimit-Reset-In": "7" })), {
    remaining: 12,
    resetInMs: 7_000,
  });
  assert.deepEqual(readRateHeaders(headers({ "Retry-After": "2" })), { remaining: null, resetInMs: 2_000 });
  assert.deepEqual(readRateHeaders(headers({ "X-RateLimit-Remaining": "soon", "X-RateLimit-Reset-In": "-3" })), {
    remaining: null,
    resetInMs: null,
  });
  assert.deepEqual(readRateHeaders(headers({})), { remaining: null, resetInMs: null });
});
