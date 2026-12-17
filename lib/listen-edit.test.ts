// Run with: npm run test:unit   (node --test, native TypeScript)
import test from "node:test";
import assert from "node:assert/strict";
import { isUnchanged, LISTEN_FIELD_MAX, parseListenEdit, sameAfterFolding } from "./listen-edit.ts";

test("fields are trimmed and inner spaces collapsed; empty album is null", () => {
  assert.deepEqual(parseListenEdit({ track: "  Quand  je regarde ", artist: "Ysé", release: "  " }), {
    track: "Quand je regarde",
    artist: "Ysé",
    release: null,
  });
});

test("track and artist are required, fields have a maximum length", () => {
  assert.equal(parseListenEdit({ track: "", artist: "A" }), null);
  assert.equal(parseListenEdit({ track: "T", artist: 3 }), null);
  assert.equal(parseListenEdit({ track: "T", artist: "A", release: "x".repeat(LISTEN_FIELD_MAX + 1) }), null);
});

test("unchanged edits are detected", () => {
  const cur = { track: "T", artist: "A", release: null };
  assert.equal(isUnchanged({ track: "T", artist: "A", release: null }, cur), true);
  assert.equal(isUnchanged({ track: "T", artist: "A", release: "B" }, cur), false);
});

test("sameAfterFolding catches case-only and spacing-only edits", () => {
  const cur = { track: "Song", artist: "Artist", release: null };
  assert.equal(sameAfterFolding({ track: "song", artist: "ARTIST", release: null }, cur), true);
  assert.equal(sameAfterFolding({ track: "Song 2", artist: "Artist", release: null }, cur), false);
  const parsed = parseListenEdit({ track: "Song", artist: "Artist", release: "  " });
  assert.ok(parsed);
  assert.equal(sameAfterFolding(parsed, cur), true);
  assert.equal(sameAfterFolding({ track: "Song", artist: "Artist", release: "Album" }, cur), false);
});
