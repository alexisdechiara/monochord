// Run with: npm run test:unit   (node --test, native TypeScript)
import test from "node:test";
import assert from "node:assert/strict";
import { csvField, exportChunks, exportFileName, isExportFormat } from "./history-export.ts";
import type { StoredListen } from "./listen-history-core.ts";

const listen = (ts: number, over: Partial<StoredListen> = {}): StoredListen => ({
  ts,
  msid: `m${ts}`,
  track: "Track",
  artist: "Artist",
  release: null,
  recordingMbid: null,
  releaseMbid: null,
  releaseGroupMbid: null,
  artistMbids: [],
  durationMs: null,
  caaReleaseMbid: null,
  caaId: null,
  ...over,
});

test("csvField quotes separators and doubles quotes", () => {
  assert.equal(csvField('Say "hi", now'), '"Say ""hi"", now"');
  assert.equal(csvField("line\nbreak"), '"line\nbreak"');
  assert.equal(csvField(null), "");
  assert.equal(csvField(42), "42");
});

test("csvField defuses formulas but keeps names starting with a dash", () => {
  assert.equal(csvField("=HYPERLINK(1)"), "'=HYPERLINK(1)");
  assert.equal(csvField("@cmd"), "'@cmd");
  assert.equal(csvField("-M-"), "-M-");
});

test("CSV: BOM + header, oldest first, MBIDs joined", () => {
  const out = [...exportChunks([listen(200, { artistMbids: ["a", "b"] }), listen(100)], "csv")].join("");
  assert.ok(out.startsWith("\uFEFFlistened_at,"));
  const lines = out.trim().split("\r\n");
  assert.equal(lines.length, 3);
  assert.ok(lines[1].startsWith("1970-01-01T00:01:40.000Z,100,"));
  assert.ok(lines[2].includes(",a;b,"));
});

test("JSON is valid, ListenBrainz-shaped and oldest first, across chunks", () => {
  const listens = Array.from({ length: 4500 }, (_, i) => listen(10_000 - i, { durationMs: 1000, client: "x" }));
  const parsed = JSON.parse([...exportChunks(listens, "json")].join(""));
  assert.equal(parsed.length, 4500);
  assert.equal(parsed[0].listened_at, 10_000 - 4499);
  assert.equal(parsed[4499].listened_at, 10_000);
  assert.deepEqual(parsed[0].track_metadata.additional_info, { duration_ms: 1000, submission_client: "x" });
  assert.equal(parsed[0].recording_msid, `m${10_000 - 4499}`);
});

test("empty history gives an empty but valid file", () => {
  assert.deepEqual(JSON.parse([...exportChunks([], "json")].join("")), []);
  assert.equal([...exportChunks([], "csv")].join("").trim().split("\r\n").length, 1);
});

test("file name is safe and dated", () => {
  assert.equal(exportFileName('a b"/c', "csv", new Date("2026-12-17T10:00:00Z")), "monochord-a_b_c-listens-2026-12-17.csv");
  assert.ok(isExportFormat("json"));
  assert.ok(!isExportFormat("xml"));
});
