// Run with: npm run test:unit   (node --test, native TypeScript)
import test from "node:test";
import assert from "node:assert/strict";
import { gini, listenerPortrait } from "./listener-portrait.ts";
import type { StoredListen } from "./listen-history-core.ts";
import { unifyIdentities } from "./listen-identity.ts";

const NOW = Math.floor(Date.parse("2026-12-16T12:00:00Z") / 1000);
const TZ = "Europe/Paris";
const DAY = 86400;

function l(daysAgo: number, artist: string, track = "t", mbid?: string, hourUtc = 14): StoredListen {
  const base = NOW - daysAgo * DAY;
  const ts = base - (base % DAY) + hourUtc * 3600;
  return {
    ts, msid: `m${ts}${artist}${track}`, track, artist, release: null,
    recordingMbid: null, releaseMbid: null, releaseGroupMbid: null,
    artistMbids: mbid ? [mbid] : [], durationMs: null, caaReleaseMbid: null, caaId: null,
  };
}
const many = (n: number, f: (i: number) => StoredListen) => Array.from({ length: n }, (_, i) => f(i));

test("an artist with and without MBID counts once in the spinning line", () => {
  const listens = [
    ...many(6, (i) => l(i + 1, "Pomme", "a", "p-mbid")),
    ...many(8, (i) => l(i + 1, "pomme", "b")),
    ...many(2, (i) => l(i + 1, "Luns")),
    ...many(2, (i) => l(i + 1, "Ysé")),
    ...many(2, (i) => l(i + 1, "Yoa")),
  ];
  // The history hands over unified listens.
  const { spinning } = listenerPortrait(unifyIdentities(listens), NOW, TZ, true);
  assert.equal(spinning.length, 1);
  assert.equal(spinning[0].mbid, "p-mbid");
});

test("no standout when listening is flat", () => {
  const listens = many(10, (i) => l(1, `Artist ${i}`));
  assert.deepEqual(listenerPortrait(listens, NOW, TZ, true).spinning, []);
});

// 30 regulars heard for years, then a window that replays them.
const regulars = Array.from({ length: 30 }, (_, i) => `Regular ${i}`);
const history = regulars.flatMap((a, i) => many(3 + i, (k) => l(60 + k, a, `x${k}`)));

test("top artists of the window that were already top artists are not discoveries", () => {
  const window = regulars.slice(0, 20).flatMap((a) => many(2, (k) => l(k + 1, a)));
  const { archetypes } = listenerPortrait([...window, ...history], NOW, TZ, true);
  assert.ok(!archetypes.some((a) => a.id === "discoverer"));
  assert.ok(archetypes.some((a) => a.id === "habitualListener"));
});

test("discoverer when most of the window's top is new", () => {
  const fresh = many(12, (i) => `Fresh ${i}`).flatMap((a) => many(3, (k) => l(k + 1, a)));
  const old = regulars.slice(0, 8).flatMap((a) => many(2, (k) => l(k + 1, a)));
  const d = listenerPortrait([...fresh, ...old, ...history], NOW, TZ, true).archetypes.find(
    (a) => a.id === "discoverer",
  );
  assert.deepEqual(d?.params, { newCount: 12, total: 20 });
});

test("no discovery verdict while the history is incomplete", () => {
  const fresh = many(12, (i) => `Fresh ${i}`).flatMap((a) => many(3, (k) => l(k + 1, a)));
  const { archetypes } = listenerPortrait([...fresh, ...history], NOW, TZ, false);
  assert.ok(!archetypes.some((a) => a.id === "discoverer" || a.id === "habitualListener"));
});

test("peak hour is read in the display time zone", () => {
  // 01:00 UTC = 02:00 in Paris (winter).
  const night = many(120, (i) => l(i % 60, `A${i % 7}`, `t${i}`, undefined, 1));
  const a = listenerPortrait(night, NOW, TZ, true).archetypes.find((x) => x.id === "nightOwl");
  assert.deepEqual(a?.params, { hour: 2 });
});

test("gini", () => {
  assert.equal(gini([]), 0);
  assert.equal(gini([5, 5, 5, 5]), 0);
  assert.ok(gini([100, 1, 1, 1]) > 0.6);
});
