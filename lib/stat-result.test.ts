// Run with: npm run test:unit   (node --test, native TypeScript)
import test from "node:test";
import assert from "node:assert/strict";
import { defaultIsEmpty, statFromError, statOk } from "./stat-result.ts";

class FakeLbError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

test("statOk: rows → ok with last_updated, no rows → pending", () => {
  assert.deepEqual(statOk([1, 2], 1700000000), {
    status: "ok",
    data: [1, 2],
    lastUpdated: 1700000000,
  });
  assert.deepEqual(statOk([1], undefined), { status: "ok", data: [1], lastUpdated: null });
  assert.deepEqual(statOk([], 1700000000), { status: "pending" });
  assert.deepEqual(statOk({ monday: [] }, null), { status: "pending" });
  assert.deepEqual(statOk({ a: 1 }, null, () => false), {
    status: "ok",
    data: { a: 1 },
    lastUpdated: null,
  });
});

test("statFromError: 204 pending, 404 none when asked, others classified", () => {
  assert.deepEqual(statFromError(new FakeLbError(204, "LB 204")), { status: "pending" });
  assert.deepEqual(statFromError(new FakeLbError(404, "LB 404"), { notFound: "none" }), {
    status: "none",
  });
  assert.deepEqual(statFromError(new FakeLbError(404, "LB 404")), {
    status: "error",
    error: "unreachable",
  });
  assert.deepEqual(statFromError(new FakeLbError(429, "LB 429")), {
    status: "error",
    error: "rateLimited",
  });
  assert.deepEqual(statFromError(new FakeLbError(504, "LB timeout")), {
    status: "error",
    error: "unavailable",
  });
  assert.deepEqual(statFromError(new Error("boom")), { status: "error", error: "unreachable" });
});

test("defaultIsEmpty", () => {
  assert.equal(defaultIsEmpty(null), true);
  assert.equal(defaultIsEmpty([]), true);
  assert.equal(defaultIsEmpty({}), true);
  assert.equal(defaultIsEmpty({ a: [] , b: [] }), true);
  assert.equal(defaultIsEmpty({ a: [1] }), false);
  assert.equal(defaultIsEmpty([0]), false);
});
