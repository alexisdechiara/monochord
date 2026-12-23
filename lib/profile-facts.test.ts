// Run with: npm run test:unit   (node --test, native TypeScript)
import test from "node:test";
import assert from "node:assert/strict";
import { profileFacts } from "./profile-facts.ts";
import type { StoredListen } from "./listen-history-core.ts";

function l(iso: string, artist: string, mbid?: string): StoredListen {
  const ts = Math.floor(Date.parse(iso) / 1000);
  return {
    ts, msid: `m${ts}${artist}`, track: "t", artist, release: null,
    recordingMbid: null, releaseMbid: null, releaseGroupMbid: null,
    artistMbids: mbid ? [mbid] : [], durationMs: null, caaReleaseMbid: null, caaId: null,
  };
}

const NOW = Math.floor(Date.parse("2026-12-16T12:00:00Z") / 1000);
const TZ = "Europe/Paris";

test("empty history has no facts", () => {
  assert.deepEqual(profileFacts([], NOW, TZ, true), { since: null, discovery: null });
});

test("since is the month of the oldest listen, in the display time zone", () => {
  const facts = profileFacts([l("2026-12-01T10:00:00Z", "A"), l("2017-11-30T23:30:00Z", "B")], NOW, TZ, true);
  assert.deepEqual(facts.since, { year: 2017, month: 12 });
});

test("discovery is the most played artist first heard this month", () => {
  const listens = [
    ...Array.from({ length: 5 }, (_, i) => l(`2026-12-1${i}T10:00:00Z`, "Old")),
    l("2025-03-01T10:00:00Z", "Old"),
    ...Array.from({ length: 4 }, (_, i) => l(`2026-12-0${i + 2}T10:00:00Z`, "Ysé", "y")),
    ...Array.from({ length: 3 }, (_, i) => l(`2026-12-0${i + 2}T11:00:00Z`, "Other")),
  ];
  assert.deepEqual(profileFacts(listens, NOW, TZ, true).discovery, { name: "Ysé", mbid: "y", count: 4 });
});

test("no discovery under the play floor or while the history is incomplete", () => {
  const two = [l("2026-12-02T10:00:00Z", "A"), l("2026-12-03T10:00:00Z", "A")];
  assert.equal(profileFacts(two, NOW, TZ, true).discovery, null);
  const three = [...two, l("2026-12-04T10:00:00Z", "A")];
  assert.equal(profileFacts(three, NOW, TZ, false).discovery, null);
  assert.equal(profileFacts(three, NOW, TZ, true).discovery?.name, "A");
});
