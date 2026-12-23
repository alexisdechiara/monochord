import { describe, it, test } from "node:test";
import assert from "node:assert/strict";

import {
  CUSTOM_BLOCK_RE,
  DEFAULT_LAYOUTS,
  MAX_CUSTOM_BLOCKS,
  MAX_VERSIONS,
  addCustomBlock,
  globalLayoutCss,
  isCustomBlock,
  isEmptyCustomBlock,
  moveBlock,
  moveVisibleBlock,
  pageLayoutSchema,
  paragraphs,
  pushVersion,
  usedMedia,
  packRows,
  resolveLayout,
  visibleBlocks,
} from "./page-layout.ts";

test("a missing or broken layout falls back to the default", () => {
  assert.deepEqual(resolveLayout("overview", undefined), DEFAULT_LAYOUTS.overview);
  assert.deepEqual(resolveLayout("overview", { blocks: "nope" }), DEFAULT_LAYOUTS.overview);
});

test("unknown and duplicate blocks are dropped, new ones appended", () => {
  const layout = resolveLayout("overview", {
    blocks: [
      { id: "hours", width: "half" },
      { id: "gone-feature" },
      { id: "hours", width: "full" },
      { id: "kpis", visible: false },
    ],
  });
  assert.deepEqual(
    layout.blocks.slice(0, 2).map((b) => [b.id, b.width, b.visible]),
    [
      ["hours", "half", true],
      ["kpis", "full", false],
    ],
  );
  assert.equal(layout.blocks.length, DEFAULT_LAYOUTS.overview.blocks.length);
  assert.equal(new Set(layout.blocks.map((b) => b.id)).size, layout.blocks.length);
});

test("a layout saved before the three-part overview keeps showing what it showed", () => {
  const layout = resolveLayout("overview", { blocks: [{ id: "kpis" }, { id: "recent" }] });
  const visible = visibleBlocks(layout).map((b) => b.id);
  assert.deepEqual(visible.slice(0, 2), ["kpis", "recent"]);
  for (const id of ["week", "year", "all-time", "highlights"]) assert.ok(!visible.includes(id), id);
  // A block it never knew still shows, even if the new default leaves it off.
  assert.ok(visible.includes("releases"));
});

test("the latest listens and loves take the place of the retired last-listen blocks", () => {
  const block = (id: string, visible: boolean) => ({ id, visible, width: "full", mobile: true });
  const layout = resolveLayout("overview", {
    blocks: [block("year", true), block("now", true), block("before", true), block("recent", false), block("loves", false)],
  });
  assert.deepEqual(layout.blocks.slice(0, 3), [
    { id: "year", visible: true, width: "full", mobile: true },
    { id: "recent", visible: true, width: "two-thirds", mobile: true },
    { id: "loves", visible: true, width: "third", mobile: true },
  ]);
  assert.equal(layout.blocks.filter((b) => b.id === "recent" || b.id === "loves").length, 2);
  // Already shown elsewhere: they stay where the owner put them.
  const kept = resolveLayout("overview", { blocks: [block("now", true), block("loves", true), block("recent", true)] });
  assert.deepEqual(kept.blocks.slice(0, 2).map((b) => [b.id, b.width]), [["loves", "full"], ["recent", "full"]]);
  // Retired blocks the owner had hidden bring nothing back.
  const off = resolveLayout("overview", { blocks: [block("now", false), block("recent", false)] });
  assert.ok(!visibleBlocks(off).some((b) => b.id === "recent"));
});

test("hidden blocks aren't rendered", () => {
  const layout = resolveLayout("overview", { blocks: [{ id: "kpis", visible: false }] });
  assert.ok(!visibleBlocks(layout).some((b) => b.id === "kpis"));
});

test("blocks move and clamp", () => {
  const l = DEFAULT_LAYOUTS.overview;
  assert.equal(moveBlock(l, 0, 2).blocks[2].id, "recent");
  assert.equal(moveBlock(l, 0, 99).blocks.at(-1)!.id, "recent");
  assert.equal(moveBlock(l, 3, 3), l);
});

test("a shown block moves past the hidden ones", () => {
  const block = (id: string, visible: boolean) => ({ id, visible, width: "full" as const, mobile: true });
  const l = { version: 1 as const, blocks: [block("recent", true), block("kpis", false), block("week", true)] };
  assert.deepEqual(moveVisibleBlock(l, "week", -1).blocks.map((b) => b.id), ["week", "kpis", "recent"]);
  assert.equal(moveVisibleBlock(l, "week", 1), l);
  assert.equal(moveVisibleBlock(l, "kpis", 1), l);
});

test("rows pack like the browser's grid", () => {
  const rows = packRows(visibleBlocks(DEFAULT_LAYOUTS.overview)).map((r) => r.map((b) => b.id));
  assert.deepEqual(rows, [
    ["recent", "loves"],
    ["week"],
    ["concerts"],
    ["year"],
    ["calendar"],
    ["top-artists", "genres"],
    ["all-time"],
    ["relations", "highlights"],
  ]);
});

test("default site settings add no CSS", () => {
  assert.equal(globalLayoutCss({ width: "normal", density: "comfortable", hiddenTabs: [] }), "");
  assert.match(globalLayoutCss({ width: "wide", density: "compact", hiddenTabs: [] }), /--page-max:96rem/);
});

describe("custom blocks", () => {
  const seq = () => 0.5;
  it("adds a note and keeps it through resolveLayout", () => {
    const withNote = addCustomBlock(DEFAULT_LAYOUTS.overview, "text", seq);
    const note = withNote.blocks.at(-1)!;
    assert.match(note.id, CUSTOM_BLOCK_RE);
    assert.equal(note.content?.kind, "text");
    const resolved = resolveLayout("overview", withNote);
    assert.deepEqual(resolved.blocks.at(-1), note);
  });

  it("drops custom blocks whose content doesn't match their id, or past the limit", () => {
    const bad = {
      blocks: [
        { id: "text-abcd1234", content: { kind: "image", media: null } },
        { id: "image-abcd1234" },
        { id: "video-abcd1234", content: { kind: "text", body: "x" } },
      ],
    };
    const r = resolveLayout("overview", bad);
    assert.ok(r.blocks.every((b) => !isCustomBlock(b)));
    let many = DEFAULT_LAYOUTS.overview;
    let n = 0;
    for (let i = 0; i < MAX_CUSTOM_BLOCKS + 3; i++) many = addCustomBlock(many, "text", () => (++n) / 1000);
    assert.equal(resolveLayout("overview", many).blocks.filter(isCustomBlock).length, MAX_CUSTOM_BLOCKS);
  });

  it("strips content from built-in blocks and rejects HTML-looking media ids", () => {
    const r = resolveLayout("overview", {
      blocks: [{ id: "kpis", content: { kind: "text", body: "<script>" } }],
    });
    assert.equal(r.blocks[0].content, undefined);
    assert.equal(
      pageLayoutSchema.safeParse({ blocks: [{ id: "image-abcd1234", content: { kind: "image", media: "../x" } }] }).success,
      false,
    );
  });

  it("knows empty blocks, paragraphs and used media", () => {
    const empty = { id: "text-aaaa", visible: true, width: "full", mobile: true, content: { kind: "text", title: "", body: " \n\n " } } as const;
    assert.equal(isEmptyCustomBlock(empty), true);
    assert.deepEqual(paragraphs("a\nb\n\n\nc"), ["a\nb", "c"]);
    const pic = { id: "image-bbbb", visible: true, width: "half", mobile: true, content: { kind: "image", media: "abcdef0123456789", alt: "", caption: "" } } as const;
    assert.equal(isEmptyCustomBlock(pic), false);
    assert.deepEqual(usedMedia({ version: 1, blocks: [empty, pic] }), ["abcdef0123456789"]);
  });
});

describe("pushVersion", () => {
  it("keeps the newest first, skips repeats and caps the list", () => {
    const a = DEFAULT_LAYOUTS.overview;
    const b = moveBlock(a, 0, 3);
    let v = pushVersion([], a, 1);
    v = pushVersion(v, a, 2);
    assert.equal(v.length, 1);
    v = pushVersion(v, b, 3);
    assert.deepEqual(v.map((x) => x.savedAt), [3, 1]);
    for (let i = 0; i < 20; i++) v = pushVersion(v, moveBlock(a, 0, i % 9), 10 + i);
    assert.ok(v.length <= MAX_VERSIONS);
  });
});
