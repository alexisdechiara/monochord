import test from "node:test";
import assert from "node:assert/strict";
import { albumOwnerStats, albumTrackCounts, fullAlbumListens, otherAlbumsOf, type AlbumIdentity } from "./album-owner-stats.ts";
import type { StoredListen } from "./listen-history-core.ts";

const ts = (iso: string) => Math.floor(Date.parse(iso) / 1000);
const NOW = ts("2026-12-16T12:00:00Z");
const TZ = "Europe/Paris";
const SPACES: AlbumIdentity = {
  mbid: "rg-spaces",
  title: "Spaces",
  artist: { mbid: "nils", name: "Nils Frahm" },
  releaseMbids: ["rel-cd", "rel-lp"],
};
const TRACKS = ["Intro", "Says", "Hammers", "Familiar"].map((title, i) => ({
  title,
  mbid: `r-${title}`,
  lengthMs: i === 0 ? 12_000 : 200_000,
}));

function l(at: number, over: Partial<StoredListen> = {}): StoredListen {
  return {
    ts: at, msid: `m${at}`, track: "Says", artist: "Nils Frahm", release: "Spaces",
    recordingMbid: null, releaseMbid: null, releaseGroupMbid: "rg-spaces",
    artistMbids: ["nils"], durationMs: null, caaReleaseMbid: null, caaId: null, ...over,
  };
}
const newestFirst = (rows: StoredListen[]) => rows.sort((a, b) => b.ts - a.ts);

test("an album never played gives null", () => {
  assert.equal(albumOwnerStats([l(NOW, { releaseGroupMbid: "rg-felt", release: "Felt" })], SPACES, NOW, TZ), null);
});

test("matches by release group, then edition, then names", () => {
  const s = albumOwnerStats(newestFirst([
    l(ts("2026-12-01T10:00:00Z")),
    l(ts("2026-11-01T10:00:00Z"), { releaseGroupMbid: null, releaseMbid: "rel-lp", release: "Spaces (LP)" }),
    l(ts("2024-03-01T10:00:00Z"), { releaseGroupMbid: null, release: "spaces ", track: "Hammers" }),
    // Same title: another group, then another artist.
    l(ts("2026-10-01T10:00:00Z"), { releaseGroupMbid: "rg-other" }),
    l(ts("2026-10-02T10:00:00Z"), { releaseGroupMbid: null, artist: "Other", artistMbids: ["other"] }),
  ]), SPACES, NOW, TZ)!;
  assert.equal(s.count, 3);
  assert.equal(s.rank, 1);
  assert.equal(s.artistShare, 3 / 4);
  assert.deepEqual(s.firstTrack, { name: "Hammers", mbid: null });
  assert.deepEqual(s.years, [{ year: 2024, count: 1 }, { year: 2025, count: 0 }, { year: 2026, count: 2 }]);
  assert.equal(s.months[11].count, 1);
});

test("the rank counts the albums played more", () => {
  const felt = { releaseGroupMbid: "rg-felt", release: "Felt" };
  const s = albumOwnerStats([l(NOW - 1, felt), l(NOW - 2, felt), l(NOW - 3)], SPACES, NOW, TZ)!;
  assert.equal(s.rank, 2);
});

test("counts each track, by recording or by title on another edition", () => {
  const listens = [
    l(NOW - 1, { recordingMbid: "r-Says" }),
    l(NOW - 2, { recordingMbid: "r-live", track: "SAYS" }),
    l(NOW - 3, { track: "Hammers" }),
    l(NOW - 4, { track: "Hammers", releaseGroupMbid: "rg-live" }),
    l(NOW - 5, { track: "Unknown" }),
  ];
  assert.deepEqual(albumTrackCounts(listens, SPACES, TRACKS), [0, 2, 1, 0]);
});

test("a full listen needs every track in one session, not the ones too short to be reported", () => {
  const start = ts("2026-12-01T10:00:00Z");
  const play = (from: number, titles: string[], step = 240) => titles.map((track, i) => l(from + i * step, { track }));
  const whole = play(start, ["Hammers", "Says", "Familiar"]);
  const cut = [...play(start + 86_400, ["Says", "Hammers"]), ...play(start + 86_400 + 7200, ["Familiar"])];
  assert.deepEqual(fullAlbumListens(newestFirst([...whole, ...cut]), SPACES, TRACKS), { count: 1, lastTs: start + 480 });
  assert.deepEqual(fullAlbumListens(newestFirst([...cut]), SPACES, TRACKS), { count: 0, lastTs: null });
  assert.equal(fullAlbumListens(newestFirst([...whole]), SPACES, TRACKS.slice(0, 3)), null);
});

test("lists the artist's other albums, without guest spots", () => {
  const listens = [
    l(NOW - 1, { releaseGroupMbid: "rg-felt", release: "Felt" }),
    l(NOW - 2, { releaseGroupMbid: "rg-melody", release: "All Melody" }),
    l(NOW - 3, { releaseGroupMbid: "rg-melody", release: "All Melody" }),
    l(NOW - 4, { releaseGroupMbid: "rg-guest", release: "Guest", artistMbids: ["big", "nils"] }),
    l(NOW - 5),
  ];
  assert.deepEqual(otherAlbumsOf(listens, SPACES).map((a) => [a.title, a.count]), [["All Melody", 2], ["Felt", 1]]);
});
