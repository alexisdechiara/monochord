// Run with: npm run test:unit   (node --test, native TypeScript)
import test from "node:test";
import assert from "node:assert/strict";
import { foldName, unifyIdentities } from "./listen-identity.ts";
import { topsOf } from "./listen-aggregate.ts";
import type { StoredListen } from "./listen-history-core.ts";

const POMME = "c75b226d-d643-41dc-a2b7-00c0ff8c8e7b";
let ts = 1_000_000;
function l(p: Partial<StoredListen> & { artist: string }): StoredListen {
  return {
    ts: ts--,
    msid: `m${ts}`,
    track: "t",
    release: null,
    recordingMbid: null,
    releaseMbid: null,
    releaseGroupMbid: null,
    artistMbids: [],
    durationMs: null,
    caaReleaseMbid: null,
    caaId: null,
    ...p,
  };
}

test("foldName ignores case, accents and spacing", () => {
  assert.equal(foldName("  Adèle   CASTILLON "), "adele castillon");
});

test("the same artist with and without MBID becomes one artist", () => {
  const listens = [
    ...Array.from({ length: 3 }, () => l({ artist: "Pomme", artistMbids: [POMME] })),
    ...Array.from({ length: 5 }, () => l({ artist: "Pomme" })),
    l({ artist: "pomme" }),
  ];
  const tops = topsOf(unifyIdentities(listens), 5);
  assert.equal(tops.artists.length, 1);
  assert.equal(tops.artists[0].listen_count, 9);
  assert.equal(tops.artists[0].artist_mbid, POMME);
});

test("a multi-artist credit doesn't teach a name, and a name with two MBIDs stays apart", () => {
  const listens = [
    l({ artist: "Angèle, Justice", artistMbids: ["a1", "j1"] }),
    l({ artist: "Angèle, Justice" }),
    l({ artist: "Nova", artistMbids: ["n1"] }),
    l({ artist: "Nova", artistMbids: ["n2"] }),
    l({ artist: "Nova" }),
  ];
  const out = unifyIdentities(listens);
  assert.deepEqual(out[1].artistMbids, []);
  assert.deepEqual(out[4].artistMbids, []);
});

test("albums and tracks are unified the same way, with the cover", () => {
  const listens = [
    l({ artist: "Pomme", artistMbids: [POMME], release: "consolation", releaseGroupMbid: "rg1", caaId: "9", caaReleaseMbid: "r1", track: "nelly", recordingMbid: "rec1" }),
    l({ artist: "Pomme", release: "Consolation", track: "Nelly" }),
  ];
  const out = unifyIdentities(listens);
  assert.equal(out[1].releaseGroupMbid, "rg1");
  assert.equal(out[1].caaId, "9");
  assert.equal(out[1].recordingMbid, "rec1");
  const tops = topsOf(out, 5);
  assert.equal(tops.albums.length, 1);
  assert.equal(tops.tracks.length, 1);
});

test("nothing to fill returns the same array", () => {
  const listens = [l({ artist: "Solo" })];
  assert.equal(unifyIdentities(listens), listens);
});
