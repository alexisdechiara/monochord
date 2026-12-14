// Run with: npm run test:unit   (node --test, native TypeScript)
import test from "node:test";
import assert from "node:assert/strict";
import { dedupeListens, isImporterClient } from "./listen-dedupe.ts";

type L = { ts: number; artist: string; track: string; client?: string | null; id: string };
const f = (l: L) => l;

test("drops the importer copy of the same play, keeps the direct one", () => {
  const listens: L[] = [
    { id: "imp", ts: 1797178989, artist: "Ysé", track: "Je te cherche partout", client: "ListenBrainz lastfm importer v2" },
    { id: "direct", ts: 1797178989, artist: "Ysé", track: "Je te cherche partout", client: "Metrolist" },
    { id: "d2", ts: 1797178784, artist: "Ysé", track: "Thessalie", client: "Metrolist" },
    { id: "i2", ts: 1797178785, artist: "ysé ", track: "thessalie", client: "ListenBrainz lastfm importer v2" },
  ];
  assert.deepEqual(dedupeListens(listens, f).map((l) => l.id), ["direct", "d2"]);
});

test("keeps real repeats further apart than the window", () => {
  const listens: L[] = [
    { id: "a", ts: 400, artist: "A", track: "x" },
    { id: "b", ts: 200, artist: "A", track: "x" },
    { id: "c", ts: 198, artist: "B", track: "y" },
  ];
  assert.deepEqual(dedupeListens(listens, f).map((l) => l.id), ["a", "b", "c"]);
});

test("isImporterClient", () => {
  assert.equal(isImporterClient("ListenBrainz lastfm importer v2"), true);
  assert.equal(isImporterClient("Metrolist"), false);
  assert.equal(isImporterClient(null), false);
});
