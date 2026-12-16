// Run with: npm run test:unit   (node --test, native TypeScript)
import test from "node:test";
import assert from "node:assert/strict";
import { isMalformedEntityPath, parseMbid, parseName, safeDecode, snapImageWidth, MAX_NAME_LENGTH } from "./request-params.ts";

test("parseMbid accepts only well-formed MBIDs", () => {
  assert.equal(parseMbid(" 0B8E0B19-0B6C-4B4A-9D5C-6B1B2C7F6E2A "), "0b8e0b19-0b6c-4b4a-9d5c-6b1b2c7f6e2a");
  assert.equal(parseMbid("../../x1"), null);
  assert.equal(parseMbid("------------------------------------"), null);
  assert.equal(parseMbid(""), null);
  assert.equal(parseMbid(null), null);
});

test("parseName trims and rejects very long names", () => {
  assert.equal(parseName("  Pomme "), "Pomme");
  assert.equal(parseName(null), "");
  assert.equal(parseName("a".repeat(MAX_NAME_LENGTH + 1)), null);
});

test("snapImageWidth keeps cache keys to a few sizes", () => {
  assert.equal(snapImageWidth("128"), 128);
  assert.equal(snapImageWidth("1111111"), 1024);
  assert.equal(snapImageWidth("90"), 64);
  assert.equal(snapImageWidth("100"), 128);
  assert.equal(snapImageWidth("abc"), 128);
  assert.equal(snapImageWidth("-5"), 128);
  assert.equal(snapImageWidth(null, 256), 256);
});

test("safeDecode never throws", () => {
  assert.equal(safeDecode("US%2DABC"), "US-ABC");
  assert.equal(safeDecode("%E0%A4%A"), null);
});

test("isMalformedEntityPath flags entity URLs whose id isn't an MBID", () => {
  const id = "0b8e0b19-0b6c-4b4a-9d5c-6b1b2c7f6e2a";
  assert.equal(isMalformedEntityPath(`/artist/${id}`), false);
  assert.equal(isMalformedEntityPath(`/release-group/${id}/opengraph-image`), false);
  assert.equal(isMalformedEntityPath(`/api/recording/${id}/listeners`), false);
  assert.equal(isMalformedEntityPath("/artist/lookup"), false);
  assert.equal(isMalformedEntityPath("/recording/by-isrc/USRC17607839"), false);
  assert.equal(isMalformedEntityPath("/stats"), false);
  assert.equal(isMalformedEntityPath("/artist/not-an-mbid"), true);
  assert.equal(isMalformedEntityPath("/embed/track/123"), true);
  assert.equal(isMalformedEntityPath("/api/artist/x/listeners"), true);
  assert.equal(isMalformedEntityPath("/release/%E0%A4%A"), true);
});
