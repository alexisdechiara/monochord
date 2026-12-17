import { test } from "node:test";
import assert from "node:assert/strict";
import {
  artistLabels,
  normalizeArtistRelations,
  relatedArtistRows,
  relationLabelId,
} from "./artist-relations.ts";

const a = (id: string, name: string) => ({ id, name });

test("normalizeArtistRelations splits members, groups, collaborations and the rest", () => {
  const r = normalizeArtistRelations([
    { type: "member of band", direction: "backward", artist: a("m1", "Member") },
    { type: "member of band", direction: "forward", artist: a("g1", "Group"), begin: "1990" },
    { type: "collaboration", direction: "forward", artist: a("c1", "Collab") },
    { type: "supporting musician", direction: "backward", attributes: ["guitar"], artist: a("s1", "Sideman") },
    { type: "official homepage", url: { resource: "https://x" } },
    { type: "recording contract", label: { id: "l1", name: "Label" } },
    { type: "founder", artist: { id: "x" } },
  ]);
  assert.deepEqual(r.members.map((x) => x.mbid), ["m1"]);
  assert.deepEqual(r.memberOf.map((x) => [x.mbid, x.begin]), [["g1", "1990"]]);
  assert.deepEqual(r.collaborations.map((x) => x.mbid), ["c1"]);
  assert.deepEqual(r.related, [
    { mbid: "s1", name: "Sideman", type: "supporting musician", direction: "backward", attributes: ["guitar"], begin: null, end: null, ended: false },
  ]);
});

test("relatedArtistRows dedupes and labels", () => {
  const rows = relatedArtistRows(
    normalizeArtistRelations([
      { type: "collaboration", artist: a("c1", "Collab") },
      { type: "sibling", artist: a("c1", "Collab") },
      { type: "weird new type", artist: a("w1", "Weird") },
    ]),
  );
  assert.deepEqual(rows, [
    { mbid: "c1", name: "Collab", label: "collaboration" },
    { mbid: "w1", name: "Weird", label: "other" },
  ]);
  assert.equal(relationLabelId("married"), "partner");
});

test("artistLabels keeps recording contracts once", () => {
  const labels = artistLabels([
    { type: "recording contract", label: { id: "l1", name: "Label" }, begin: "2001" },
    { type: "recording contract", label: { id: "l1", name: "Label" } },
    { type: "other", label: { id: "l2", name: "Nope" } },
  ]);
  assert.deepEqual(labels, [{ mbid: "l1", name: "Label", begin: "2001", end: null }]);
});
