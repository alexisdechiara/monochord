import { test } from "node:test";
import assert from "node:assert/strict";

import {
  DEFAULT_LAYOUTS,
  globalLayoutCss,
  moveBlock,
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

test("hidden blocks aren't rendered", () => {
  const layout = resolveLayout("overview", { blocks: [{ id: "kpis", visible: false }] });
  assert.ok(!visibleBlocks(layout).some((b) => b.id === "kpis"));
});

test("blocks move and clamp", () => {
  const l = DEFAULT_LAYOUTS.overview;
  assert.equal(moveBlock(l, 0, 2).blocks[2].id, "kpis");
  assert.equal(moveBlock(l, 0, 99).blocks.at(-1)!.id, "kpis");
  assert.equal(moveBlock(l, 3, 3), l);
});

test("rows pack like the browser's grid", () => {
  const rows = packRows(DEFAULT_LAYOUTS.overview.blocks).map((r) => r.map((b) => b.id));
  assert.deepEqual(rows, [
    ["kpis"],
    ["recent", "loves"],
    ["calendar"],
    ["months", "hours", "genres"],
    ["top-artists", "top-albums"],
  ]);
});

test("default site settings add no CSS", () => {
  assert.equal(globalLayoutCss({ width: "normal", density: "comfortable", hiddenTabs: [] }), "");
  assert.match(globalLayoutCss({ width: "wide", density: "compact", hiddenTabs: [] }), /--page-max:96rem/);
});
