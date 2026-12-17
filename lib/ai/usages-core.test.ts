// Run with: npm run test:unit   (node --test, native TypeScript)
import test from "node:test";
import assert from "node:assert/strict";

import type { StoredListen } from "../listen-history-core.ts";
import {
  acceptDiscoveries,
  albumsForMood,
  cleanMoods,
  historySearchParams,
  cleanDescription,
  albumMoodPrompt,
  portraitPrompt,
  longTimeArtists,
  newDiscoveries,
  plainText,
  portraitInput,
  textFingerprint,
} from "./usages-core.ts";

const DAY = 86_400;
const NOW = 1_800_000_000;

function listen(ts: number, artist: string, mbid: string | null, rg?: { mbid: string; title: string }): StoredListen {
  return {
    ts,
    msid: null,
    track: `t-${ts}`,
    artist,
    release: rg?.title ?? null,
    recordingMbid: null,
    releaseMbid: null,
    releaseGroupMbid: rg?.mbid ?? null,
    artistMbids: mbid ? [mbid] : [],
    durationMs: null,
    caaReleaseMbid: null,
    caaId: null,
  };
}

/** Newest first, like the history. */
const newestFirst = (ls: StoredListen[]) => [...ls].sort((a, b) => b.ts - a.ts);

test("textFingerprint is stable and tells texts apart", () => {
  assert.equal(textFingerprint("abc"), textFingerprint("abc"));
  assert.notEqual(textFingerprint("abc"), textFingerprint("abd"));
  assert.match(textFingerprint(""), /^[0-9a-f]{8}$/);
});

test("plainText strips markup and caps length", () => {
  assert.equal(plainText("  <b>Hello</b> **world**\n\n# hi ", 100), "Hello world hi");
  assert.equal(plainText("abcdef", 3), "abc");
});

test("historySearchParams keeps only known artists and real filters", () => {
  const artists = ["Daft Punk", "Beyoncé"];
  assert.deepEqual(historySearchParams({ period: "30d", artist: "beyonce", text: null }, artists), {
    period: "30d",
    artist: "Beyoncé",
  });
  assert.deepEqual(historySearchParams({ period: "all", artist: "Made Up Band", text: " <i>night</i> " }, artists), {
    q: "night",
  });
});

test("cleanMoods lowercases, dedupes and caps at four", () => {
  assert.deepEqual(cleanMoods(["Calm.", "calm", "Late-night", "**Warm**", "dreamy", "extra"]), [
    "calm",
    "late-night",
    "warm",
    "dreamy",
  ]);
});

test("albumsForMood skips albums without a release-group MBID", () => {
  const ls = newestFirst([
    listen(NOW - 1, "A", "a", { mbid: "rg1", title: "One" }),
    listen(NOW - 2, "A", "a", { mbid: "rg1", title: "One" }),
    listen(NOW - 3, "B", "b"),
    listen(NOW - 4, "C", "c", { mbid: "rg2", title: "Two" }),
  ]);
  assert.deepEqual(
    albumsForMood(ls, 5).map((a) => a.mbid),
    ["rg1", "rg2"],
  );
});

test("newDiscoveries finds artists first heard recently and played enough", () => {
  const ls = newestFirst([
    // Old favourite, still played.
    listen(NOW - 400 * DAY, "Old", "old"),
    listen(NOW - 2 * DAY, "Old", "old"),
    listen(NOW - 1 * DAY, "Old", "old"),
    // New and played 3 times: a discovery.
    listen(NOW - 10 * DAY, "New", "new"),
    listen(NOW - 5 * DAY, "New", "new"),
    listen(NOW - 1 * DAY, "New", "new"),
    // New but played once: not yet.
    listen(NOW - 3 * DAY, "Once", "once"),
  ]);
  const found = newDiscoveries(ls, NOW);
  assert.deepEqual(found.map((d) => d.mbid), ["new"]);
  assert.equal(found[0].count, 3);
  assert.equal(found[0].firstTs, NOW - 10 * DAY);
  assert.deepEqual(longTimeArtists(ls, NOW - 10 * DAY), ["Old"]);
});

test("acceptDiscoveries drops unasked artists and unknown related names", () => {
  const asked = [{ mbid: "new", name: "New", count: 3, firstTs: NOW }];
  const out = acceptDiscoveries(
    {
      items: [
        { mbid: "new", text: "Ça colle.", related: ["old", "Ghost"] },
        { mbid: "other", text: "x", related: [] },
      ],
    },
    asked,
    ["Old"],
    42,
    "fr",
  );
  assert.deepEqual(out, [["new", { lang: "fr", text: "Ça colle.", related: ["Old"], at: 42 }]]);
});

test("portraitInput needs enough listens and summarises the year", () => {
  const few = newestFirst(Array.from({ length: 10 }, (_, i) => listen(NOW - i * DAY, "A", "a")));
  assert.equal(portraitInput("me", few, NOW), null);
  const many = newestFirst(
    Array.from({ length: 60 }, (_, i) => listen(NOW - i * DAY, i % 3 ? "A" : "B", i % 3 ? "a" : "b")),
  );
  const input = portraitInput("me", many, NOW, { archetypes: ["nightOwl"] });
  assert.ok(input);
  assert.equal(input.listens12m, 60);
  assert.deepEqual(input.artists12m, ["A", "B"]);
  assert.deepEqual(input.archetypes, ["nightOwl"]);
});

test("prompts ask for the site's language only", () => {
  const mood = albumMoodPrompt({ mbid: "m", title: "T", artist: "A", tags: [] }, "fr");
  assert.match(mood.system, /French/);
  assert.doesNotMatch(mood.system, /English/);
  const input = { name: "me", listens12m: 100, artists12m: ["A"], albums12m: [], recentArtists: [], archetypes: [], genres: [] };
  assert.match(portraitPrompt(input, "en").system, /Write in English/);
});

test("cleanDescription keeps paragraphs and trims the rest", () => {
  assert.equal(cleanDescription("  Hi   there \r\n\r\n\r\n\nSecond  "), "Hi there\n\nSecond");
  assert.equal(cleanDescription("x".repeat(900)).length, 600);
});
