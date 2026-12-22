import assert from "node:assert/strict";
import test from "node:test";
import { DEFAULT_LIGHT } from "./theme.ts";
import { appBackground, appShortcuts } from "./web-manifest.ts";

test("the launch screen takes the light theme's background, as hex", () => {
  assert.equal(appBackground(null), "#ffffff");
  assert.equal(appBackground({ light: { ...DEFAULT_LIGHT, background: "#fdf6e3" } }), "#fdf6e3");
  assert.equal(appBackground({ light: { ...DEFAULT_LIGHT, background: "nope" } }), "#ffffff");
});

test("a hidden tab has no shortcut", () => {
  assert.deepEqual(appShortcuts(["stats"]).map((s) => s.url), ["/listens", "/loves"]);
});
