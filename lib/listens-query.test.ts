// Run with: npm run test:unit   (node --test, native TypeScript)
import test from "node:test";
import assert from "node:assert/strict";
import {
  artistOptions,
  filterListens,
  fold,
  genreIndex,
  genreOptions,
  groupByDay,
  monthParam,
  parseMonth,
  parsePeriod,
  storedToListen,
} from "./listens-query.ts";
import { makeLocalizer } from "./overview-stats.ts";
import type { StoredListen } from "./listen-history-core.ts";

const tz = makeLocalizer("Europe/Paris");
const at = (iso: string) => Math.floor(Date.parse(iso) / 1000);

function l(iso: string, artist: string, track = "t", extra: Partial<StoredListen> = {}): StoredListen {
  const ts = at(iso);
  return {
    ts,
    msid: `m${ts}`,
    track,
    artist,
    release: null,
    recordingMbid: null,
    releaseMbid: null,
    releaseGroupMbid: null,
    artistMbids: [],
    durationMs: null,
    caaReleaseMbid: null,
    caaId: null,
    ...extra,
  };
}

// Newest first, like the cache.
const history = [
  l("2026-12-14T15:40:00Z", "Ysé", "Lune", { release: "Nuits" }),
  l("2026-12-14T15:36:00Z", "Ysé", "Soleil"),
  l("2026-12-14T15:30:00Z", "Clou", "Orage"),
  l("2026-12-14T15:10:00Z", "Coralie Fischer", "Vent"),
  // 22:30 UTC on the 13th is still the 13th in Paris (23:30).
  l("2026-12-13T22:30:00Z", "Beyoncé", "Halo"),
  l("2026-12-01T10:00:00Z", "Clou", "Ancien"),
];
const now = at("2026-12-14T16:00:00Z");

test("parsePeriod falls back to all", () => {
  assert.equal(parsePeriod("7d"), "7d");
  assert.equal(parsePeriod("nope"), "all");
  assert.equal(parsePeriod(undefined), "all");
});

test("fold ignores case, accents and extra spaces", () => {
  assert.equal(fold("  Beyoncé  Knowles "), "beyonce knowles");
});

test("today uses the display time zone", () => {
  const out = filterListens(history, { period: "today" }, now, tz);
  assert.deepEqual(out.map((x) => x.track), ["Lune", "Soleil", "Orage", "Vent"]);
});

test("7d and 30d are rolling windows", () => {
  assert.equal(filterListens(history, { period: "7d" }, now, tz).length, 5);
  assert.equal(filterListens(history, { period: "30d" }, now, tz).length, 6);
});

test("text search covers title, artist and album, accent-insensitive", () => {
  assert.deepEqual(
    filterListens(history, { period: "all", q: "nuits" }, now, tz).map((x) => x.track),
    ["Lune"],
  );
  assert.deepEqual(
    filterListens(history, { period: "all", q: "beyonce" }, now, tz).map((x) => x.track),
    ["Halo"],
  );
});

test("artist filter matches the folded name", () => {
  const out = filterListens(history, { period: "all", artist: "clou" }, now, tz);
  assert.deepEqual(out.map((x) => x.track), ["Orage", "Ancien"]);
});

test("365d is a rolling year", () => {
  const listens = [l("2026-01-02T10:00:00Z", "Clou"), l("2025-12-01T10:00:00Z", "Clou")];
  assert.equal(filterListens(listens, { period: "365d" }, now, tz).length, 1);
});

test("the genre filter reads the artists' genres, by MBID then by name", () => {
  const genres = genreIndex([
    { id: "mb-yse", name: "Ysé", genres: ["chanson", "pop"] },
    { id: "mb-clou", name: "Clou", genres: ["pop"] },
    { id: "mb-none", name: "Beyoncé", genres: [] },
  ]);
  const withMbid = l("2026-12-14T10:00:00Z", "Ysé feat. Clou", "Duo", { artistMbids: ["mb-yse", "mb-clou"] });
  const listens = [...history, withMbid];
  const tracks = (genre: string) =>
    filterListens(listens, { period: "all", genre, genres }, now, tz).map((x) => x.track);
  assert.deepEqual(tracks("chanson"), ["Lune", "Soleil", "Duo"]);
  assert.deepEqual(tracks("jazz"), []);
  // A listen counts once per genre, whoever brings it.
  assert.deepEqual(genreOptions(listens, genres), ["pop", "chanson"]);
  // Genres not known yet: nothing matches, rather than everything.
  assert.equal(filterListens(listens, { period: "all", genre: "pop" }, now, tz).length, 0);
});

test("artistOptions sorts by play count", () => {
  assert.deepEqual(artistOptions(history).slice(0, 2), ["Clou", "Ysé"]);
});

test("groupByDay splits on local days", () => {
  const groups = groupByDay(history, tz);
  assert.deepEqual(
    groups.map((g) => [g.key, g.listens.length]),
    [["2026-12-14", 4], ["2026-12-13", 1], ["2026-12-1", 1]],
  );
});

test("storedToListen keeps what the row and the delete action need", () => {
  const listen = storedToListen(history[0]);
  assert.equal(listen.listened_at, history[0].ts);
  assert.equal(listen.recording_msid, history[0].msid);
  assert.equal(listen.track_metadata.release_name, "Nuits");
  assert.equal(
    (listen.track_metadata.additional_info as { recording_msid?: string }).recording_msid,
    history[0].msid,
  );
});

test("a month filter keeps that local month only", () => {
  const ls = [
    l("2026-12-01T00:30:00Z", "A"), // 1 Dec in Paris
    l("2026-11-30T23:30:00Z", "A"), // already 1 Dec in Paris
    l("2026-11-30T22:30:00Z", "A"), // 30 Nov in Paris
  ];
  const now = at("2026-12-14T12:00:00Z");
  const dec = filterListens(ls, { period: "7d", month: { y: 2026, m: 12 } }, now, tz);
  assert.equal(dec.length, 2);
  assert.deepEqual(parseMonth("2026-03"), { y: 2026, m: 3 });
  assert.equal(parseMonth("2026-13"), null);
  assert.equal(parseMonth("26-03"), null);
  assert.equal(parseMonth(undefined), null);
  assert.equal(monthParam({ y: 2026, m: 3 }), "2026-03");
});
