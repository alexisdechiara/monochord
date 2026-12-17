import { test } from "node:test";
import assert from "node:assert/strict";
import { creditsFromRelations } from "./mb-credits.ts";

test("creditsFromRelations groups by role, merges details, reads works", () => {
  const groups = creditsFromRelations([
    { type: "producer", attributes: ["co"], artist: { id: "p", name: "Prod" } },
    { type: "instrument", attributes: ["guitar"], artist: { id: "g", name: "Guitarist" } },
    { type: "instrument", attributes: ["bass guitar"], artist: { id: "g", name: "Guitarist" } },
    { type: "url", url: { resource: "https://x" } },
    {
      type: "performance",
      work: {
        relations: [
          { type: "composer", artist: { id: "c", name: "Composer" } },
          { type: "lyricist", artist: { id: "c", name: "Composer" } },
        ],
      },
    },
    { type: "strange role", artist: { id: "s", name: "S" } },
  ]);
  assert.deepEqual(
    groups.map((g) => [g.role, g.people.map((p) => `${p.name}:${p.details.join("+")}`)]),
    [
      ["composer", ["Composer:"]],
      ["lyricist", ["Composer:"]],
      ["producer", ["Prod:"]],
      ["instrument", ["Guitarist:guitar+bass guitar"]],
      ["other", ["S:"]],
    ],
  );
  assert.equal(groups.at(-1)?.rawType, "strange role");
});

import { releaseLabels } from "./mb-credits.ts";

test("releaseLabels dedupes, skips [no label], keeps a catalogue number", () => {
  assert.deepEqual(
    releaseLabels([
      { "catalog-number": null, label: { id: "a", name: "A Records" } },
      { "catalog-number": "AR-1", label: { id: "a", name: "A Records" } },
      { label: { id: "n", name: "[no label]" } },
      { label: null },
    ]),
    [{ mbid: "a", name: "A Records", catalog: "AR-1" }],
  );
});
