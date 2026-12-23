import test from "node:test";
import assert from "node:assert/strict";
import { dayPart, trackOwnerStats } from "./track-owner-stats.ts";
import type { StoredListen } from "./listen-history-core.ts";

const ts = (iso: string) => Math.floor(Date.parse(iso) / 1000);
const NOW = ts("2026-12-16T12:00:00Z");
const TZ = "Europe/Paris";
const SAYS = { mbid: "r-says", title: "Says", artist: { mbid: "nils", name: "Nils Frahm" } };

function l(at: number, track = "Says", recordingMbid: string | null = `r-${track.toLowerCase()}`): StoredListen {
  return {
    ts: at, msid: `m${at}`, track, artist: "Nils Frahm", release: null,
    recordingMbid, releaseMbid: null, releaseGroupMbid: null,
    artistMbids: ["nils"], durationMs: null, caaReleaseMbid: null, caaId: null,
  };
}
const newestFirst = (rows: StoredListen[]) => rows.sort((a, b) => b.ts - a.ts);

test("a track never played gives null", () => {
  assert.equal(trackOwnerStats([l(NOW, "Hammers")], SAYS, NOW, TZ), null);
});

test("counts by recording, by title only without one", () => {
  const s = trackOwnerStats(newestFirst([
    l(ts("2026-12-01T10:00:00Z")),
    l(ts("2026-12-01T11:00:00Z")),
    l(ts("2026-11-01T10:00:00Z"), "says", null),
    l(ts("2026-10-01T10:00:00Z"), "Says", "r-live"),
  ]), SAYS, NOW, TZ)!;
  assert.equal(s.count, 3);
  assert.equal(s.rank, 1);
  assert.deepEqual(s.biggestDay, { count: 2, ts: ts("2026-12-01T10:00:00Z") });
  assert.deepEqual(s.months.slice(-2).map((m) => m.count), [1, 2]);
  assert.deepEqual(s.latest[0], { ts: ts("2026-12-01T11:00:00Z"), part: "midday" });
});

test("what comes next: twice at least, in the same session, not the track itself", () => {
  const rows: StoredListen[] = [];
  for (let d = 0; d < 3; d++) {
    const at = NOW - (d + 1) * 86_400;
    rows.push(l(at), l(at + 300, "Hammers"));
  }
  const at = NOW - 10 * 86_400;
  rows.push(l(at), l(at + 300), l(at + 600, "Felt"), l(at + 9000), l(at + 20_000, "Late"), l(at + 40_000), l(at + 70_000, "Late"));
  const s = trackOwnerStats(newestFirst(rows), SAYS, NOW, TZ)!;
  assert.deepEqual(s.next.map((n) => [n.listen.track, n.count]), [["Hammers", 3]]);
});

test("the day is cut in five", () => {
  assert.deepEqual([2, 8, 12, 15, 21].map(dayPart), ["night", "morning", "midday", "afternoon", "evening"]);
});
