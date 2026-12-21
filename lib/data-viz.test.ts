// Run with: npm run test:unit   (node --test, native TypeScript)
import test from "node:test";
import assert from "node:assert/strict";
import {
  areaPath,
  bumpRanks,
  deltaDirection,
  linePath,
  litSegments,
  relativeDelta,
  shares,
  sparklinePoints,
} from "./data-viz.ts";

test("relativeDelta compares with the previous value", () => {
  assert.equal(relativeDelta(110, 100), 0.1);
  assert.equal(relativeDelta(50, 100), -0.5);
  assert.equal(relativeDelta(0, 0), 0);
  assert.equal(relativeDelta(5, 0), null);
  assert.equal(relativeDelta(5, null), null);
  assert.equal(relativeDelta(5, undefined), null);
});

test("deltaDirection treats tiny changes as flat", () => {
  assert.equal(deltaDirection(0.2), "up");
  assert.equal(deltaDirection(-0.2), "down");
  assert.equal(deltaDirection(0.001), "flat");
  assert.equal(deltaDirection(0), "flat");
});

test("sparklinePoints spans the box and keeps the padding", () => {
  const pts = sparklinePoints([0, 5, 10], 100, 20, 2);
  assert.deepEqual(pts, [
    { x: 0, y: 18 },
    { x: 50, y: 10 },
    { x: 100, y: 2 },
  ]);
  assert.deepEqual(sparklinePoints([], 100, 20), []);
  assert.deepEqual(sparklinePoints([3], 100, 20), [{ x: 50, y: 10 }]);
  assert.deepEqual(
    sparklinePoints([4, 4], 10, 20).map((p) => p.y),
    [10, 10],
  );
});

test("paths are built from the points", () => {
  const pts = [
    { x: 0, y: 5 },
    { x: 10, y: 1 },
  ];
  assert.equal(linePath(pts), "M0 5 L10 1");
  assert.equal(areaPath(pts, 20), "M0 5 L10 1 L10 20 L0 20 Z");
  assert.equal(areaPath([], 20), "");
});

test("litSegments rounds and clamps", () => {
  assert.equal(litSegments(5, 10, 10), 5);
  assert.equal(litSegments(14, 10, 10), 10);
  assert.equal(litSegments(-1, 10, 10), 0);
  assert.equal(litSegments(3, 0, 10), 0);
  assert.equal(litSegments(1, 3, 10), 3);
});

test("shares add up to 100", () => {
  assert.deepEqual(shares([1, 1, 1]), [34, 33, 33]);
  assert.deepEqual(shares([50, 50]), [50, 50]);
  assert.deepEqual(shares([0, 0]), [0, 0]);
  assert.deepEqual(shares([3, 0, -2, 1]), [75, 0, 0, 25]);
  const s = shares([7, 13, 29, 51, 2]);
  assert.equal(s.reduce((a, b) => a + b, 0), 100);
});

test("bumpRanks ranks each step, ties in series order", () => {
  assert.deepEqual(
    bumpRanks([
      [1, 5, 9],
      [3, 5, 6],
      [0, 7, 7],
    ]),
    [
      [2, 2, 1],
      [1, 3, 3],
      [3, 1, 2],
    ],
  );
  assert.deepEqual(bumpRanks([]), []);
});
