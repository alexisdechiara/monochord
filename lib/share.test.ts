// Run with: npm run test:unit   (node --test, native TypeScript)
import test from "node:test";
import assert from "node:assert/strict";
import {
  embedSrc,
  iframeCode,
  listensInPeriod,
  ogImagePath,
  pageFromPath,
  parseCardId,
  parsePeriod,
  parsePictureFormat,
  parseTheme,
  relationsView,
  shareLink,
} from "./share.ts";
import type { StoredListen } from "./listen-history-core.ts";

const O = "https://music.example.org/";

function l(iso: string): StoredListen {
  const ts = Math.floor(Date.parse(iso) / 1000);
  return {
    ts, msid: `m${ts}`, track: "t", artist: "a", release: null,
    recordingMbid: null, releaseMbid: null, releaseGroupMbid: null,
    artistMbids: [], durationMs: null, caaReleaseMbid: null, caaId: null,
  };
}

test("parsers fall back to safe defaults", () => {
  assert.equal(parseCardId("top-artists"), "top-artists");
  assert.equal(parseCardId("constructor"), null);
  assert.equal(parseCardId(undefined), null);
  assert.equal(parsePeriod("30d"), "30d");
  assert.equal(parsePeriod(["all", "1y"]), "all");
  assert.equal(parsePeriod("forever"), "1y");
  assert.equal(parseTheme("dark"), "dark");
  assert.equal(parseTheme("<x>"), "auto");
  assert.equal(pageFromPath("/stats"), "stats");
  assert.equal(pageFromPath("/artist/x"), null);
});

test("links carry the card and its period only when it has one", () => {
  assert.equal(shareLink(O, "stats"), "https://music.example.org/stats");
  assert.equal(
    shareLink(O, "overview", "top-artists", "90d"),
    "https://music.example.org/?card=top-artists&period=90d#top-artists",
  );
  assert.equal(shareLink(O, "overview", "months", "90d"), "https://music.example.org/?card=months#months");
});

test("the Relations map: picture shapes, and links that keep what is shown", () => {
  assert.equal(pageFromPath("/relations"), "relations");
  assert.equal(parsePictureFormat("story"), "story");
  assert.equal(parsePictureFormat("constructor"), "landscape");
  assert.equal(parsePictureFormat(null), "landscape");
  assert.equal(ogImagePath({ page: "relations" }), "/og/relations.png");
  assert.equal(ogImagePath({ page: "relations", format: "landscape" }), "/og/relations.png");
  assert.equal(ogImagePath({ page: "relations", format: "square" }), "/og/relations.png?format=square");
  assert.equal(relationsView("?artist=a1&to=b2&utm=x"), "?artist=a1&to=b2");
  assert.equal(relationsView("?to=b2"), "");
});

test("embed source and preview image", () => {
  assert.equal(
    embedSrc(O, "top-albums", { period: "all", theme: "dark" }),
    "https://music.example.org/embed/card/top-albums?period=all&theme=dark",
  );
  assert.equal(embedSrc(O, "recent", { period: "all", theme: "auto" }), "https://music.example.org/embed/card/recent");
  assert.equal(ogImagePath({ page: "loves" }), "/og/loves.png");
  assert.equal(ogImagePath({ card: "top-artists" }, O), "https://music.example.org/og/card/top-artists.png?period=1y");
});

test("iframe code escapes the title", () => {
  const code = iframeCode("https://x/embed/card/recent", "full", `Top "A" <b>`);
  assert.match(code, /width="100%" height="400"/);
  assert.match(code, /title="Top &quot;A&quot; &lt;b&gt;"/);
});

test("periods: rolling days and the 12 calendar months", () => {
  const now = Math.floor(Date.parse("2026-12-16T12:00:00Z") / 1000);
  const listens = [
    l("2026-12-10T10:00:00Z"),
    l("2026-10-01T10:00:00Z"),
    l("2026-01-01T10:00:00Z"),
    l("2025-12-31T22:30:00Z"), // 23:30 in Paris: still December 2025, outside 12 months
  ];
  assert.equal(listensInPeriod(listens, "30d", now, "Europe/Paris").length, 1);
  assert.equal(listensInPeriod(listens, "90d", now, "Europe/Paris").length, 2);
  assert.equal(listensInPeriod(listens, "1y", now, "Europe/Paris").length, 3);
  assert.equal(listensInPeriod(listens, "all", now, "Europe/Paris").length, 4);
});
