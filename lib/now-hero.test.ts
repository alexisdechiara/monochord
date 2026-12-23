import { test } from "node:test";
import assert from "node:assert/strict";

import type { StoredListen } from "./listen-history-core.ts";
import { playFacts, playNumber, sameTrack } from "./now-hero.ts";

const listen = (ts: number, track: string, recordingMbid: string | null = null): StoredListen => ({
  ts, msid: `m${ts}`, track, artist: "Nils Frahm", release: null, recordingMbid, releaseMbid: null,
  releaseGroupMbid: null, artistMbids: [], durationMs: null, caaReleaseMbid: null, caaId: null,
});

test("each recent track once, counted over the whole history", () => {
  const history = [listen(9000, "Says", "a"), listen(8000, "Ambre", "b"), listen(7000, "Says", "a"), listen(10, "Says", "a")];
  const facts = playFacts(history, 3);
  assert.deepEqual(facts.map((f) => [f.track, f.count, f.lastTs]), [["Says", 3, 9000], ["Ambre", 1, 8000]]);
});

test("the play number is only given when it is sure", () => {
  const facts = playFacts([listen(9000, "Says", "a"), listen(10, "Says", "a")]);
  const says = { mbid: "a", artist: "Nils Frahm", track: "Says" };
  assert.equal(playNumber(facts, says, 9000), 2);
  assert.equal(playNumber(facts, says, 9100), null);
  assert.equal(playNumber(facts, says, 20_000), 3);
  assert.equal(playNumber(facts, { ...says, mbid: "z", track: "Other" }, 20_000), null);
});

test("names decide when one side has no MBID", () => {
  assert.equal(sameTrack({ mbid: null, artist: "A", track: "x" }, { mbid: "1", artist: "a", track: "X" }), true);
  assert.equal(sameTrack({ mbid: "2", artist: "A", track: "x" }, { mbid: "1", artist: "A", track: "x" }), false);
});
