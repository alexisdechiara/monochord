// Run with: npm run test:unit   (node --test, native TypeScript)
import test from "node:test";
import assert from "node:assert/strict";
import { periodChange } from "./stats-headline.ts";
import { periodWindow } from "./stats-period.ts";
import { listensBetween } from "./stats-history.ts";
import type { StoredListen } from "./listen-history-core.ts";

const TZ = "Europe/Paris";
const at = (iso: string) => Math.floor(Date.parse(iso) / 1000);
const NOW = at("2026-07-01T12:00:00Z");
const l = (ts: number, artist = "A"): StoredListen => ({
  ts, msid: `${ts}${artist}`, track: "t", artist, release: null,
  recordingMbid: null, releaseMbid: null, releaseGroupMbid: null,
  artistMbids: [], durationMs: null, caaReleaseMbid: null, caaId: null,
});
const run = (from: string, n: number, artist = "A") =>
  Array.from({ length: n }, (_, i) => l(at(from) + i * 3600, artist));
const newestFirst = (...lists: StoredListen[][]) => lists.flat().sort((a, b) => b.ts - a.ts);

const change = (history: StoredListen[], period: "this_year" | "year" | "all_time" = "this_year") => {
  const win = periodWindow(period, NOW, TZ, history.at(-1)!.ts);
  return periodChange(history, period, win, listensBetween(history, win.start, win.end).length);
};

test("a running period is compared with the same stretch of the one before", () => {
  const history = newestFirst(
    run("2026-02-01T00:00:00Z", 60),
    run("2025-02-01T00:00:00Z", 50),
    // Later in 2025 than today's date: left out.
    run("2025-11-01T00:00:00Z", 100),
    run("2024-01-01T00:00:00Z", 1),
  );
  assert.deepEqual(change(history), { direction: "more", pct: 20 });
});

test("less, same, and nothing to compare", () => {
  const old = run("2024-01-01T00:00:00Z", 1);
  assert.deepEqual(change(newestFirst(run("2026-02-01T00:00:00Z", 25), run("2025-02-01T00:00:00Z", 50), old)), {
    direction: "less",
    pct: 50,
  });
  assert.equal(
    change(newestFirst(run("2026-02-01T00:00:00Z", 50), run("2025-02-01T00:00:00Z", 50), old))?.direction,
    "same",
  );
  assert.equal(change(newestFirst(run("2026-02-01T00:00:00Z", 50), run("2025-02-01T00:00:00Z", 5), old)), null);
  // The history starts inside the year before.
  assert.equal(change(newestFirst(run("2026-02-01T00:00:00Z", 50), run("2025-02-01T00:00:00Z", 50))), null);
  assert.equal(change(newestFirst(run("2026-02-01T00:00:00Z", 50), old), "all_time"), null);
});
