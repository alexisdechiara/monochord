import { test } from "node:test";
import assert from "node:assert/strict";

import { DEFAULT_APPEARANCE, appearanceSchema, artistChartColor } from "./appearance.ts";

test("adaptive charts use the artist's colour only when on and known", () => {
  assert.equal(artistChartColor(true, "#ff0000"), "#ff0000");
  assert.equal(artistChartColor(true, null), "var(--primary)");
  assert.equal(artistChartColor(false, "#ff0000"), "var(--primary)");
});

test("appearance defaults to adaptive and rejects junk", () => {
  assert.equal(DEFAULT_APPEARANCE.adaptive, true);
  assert.equal(appearanceSchema.safeParse({ adaptive: "yes" }).success, false);
});
