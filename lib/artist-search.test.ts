// Run with: npm run test:unit   (node --test, native TypeScript)
import test from "node:test";
import assert from "node:assert/strict";
import {
  escapeLucene,
  matchOwnerArtists,
  matchOwnerEntries,
  matchPages,
  ownerAlbums,
  ownerArtists,
  ownerTracks,
  parseSearchQuery,
} from "./artist-search.ts";
import type { StoredListen } from "./listen-history-core.ts";

function l(artist: string, mbid?: string): StoredListen {
  return {
    ts: 1, msid: null, track: "t", artist, release: null, recordingMbid: null, releaseMbid: null,
    releaseGroupMbid: null, artistMbids: mbid ? [mbid] : [], durationMs: null, caaReleaseMbid: null, caaId: null,
  };
}

test("matches accent- and case-insensitively, word starts first, then plays", () => {
  const artists = ownerArtists([l("Ysé", "y"), l("Ysé", "y"), l("Lysée"), l("Lysée"), l("Lysée"), l("Other")]);
  assert.deepEqual(
    matchOwnerArtists(artists, "yse").map((a) => [a.name, a.count]),
    [["Ysé", 2], ["Lysée", 3]],
  );
  assert.deepEqual(matchOwnerArtists(artists, "y"), []);
});

test("query checks and Lucene escaping", () => {
  assert.equal(parseSearchQuery("  a "), null);
  assert.equal(parseSearchQuery(" AC/DC  live "), "AC/DC live");
  assert.equal(parseSearchQuery("x".repeat(101)), null);
  assert.equal(escapeLucene('AC/DC "live"'), 'AC\\/DC \\"live\\"');
});

test("albums and tracks from the history, grouped by MBID or by artist + title", () => {
  const rows: StoredListen[] = [
    { ...l("Air"), track: "La Femme d’argent", release: "Moon Safari", releaseGroupMbid: "rg1" },
    { ...l("Air"), track: "La Femme d’argent", release: "Moon Safari", releaseGroupMbid: "rg1" },
    { ...l("Daft Punk"), track: "Femme", release: null },
  ];
  assert.deepEqual(
    matchOwnerEntries(ownerAlbums(rows), "moon").map((a) => [a.title, a.mbid, a.count]),
    [["Moon Safari", "rg1", 2]],
  );
  assert.deepEqual(
    matchOwnerEntries(ownerTracks(rows), "femme").map((a) => [a.title, a.count]),
    [["La Femme d’argent", 2], ["Femme", 1]],
  );
});

test("pages match on any of their names from one letter", () => {
  const pages = [
    { key: "stats", names: ["Stats"] },
    { key: "loves", names: ["Coups de cœur", "Cœurs"] },
  ];
  assert.deepEqual(matchPages(pages, "coeur").map((p) => p.key), ["loves"]);
  assert.deepEqual(matchPages(pages, ""), []);
});
