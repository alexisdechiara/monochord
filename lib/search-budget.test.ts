// Run with: npm run test:unit   (node --test, native TypeScript)
import test from "node:test";
import assert from "node:assert/strict";
import { createCatalogBudget } from "./search-budget.ts";

test("the catalog search steps aside when the MusicBrainz queue is busy", () => {
  const may = createCatalogBudget();
  assert.equal(may(9, 0), true);
  assert.equal(may(10, 0), false);
});

test("at most 20 catalog searches a minute for the whole instance", () => {
  const may = createCatalogBudget();
  for (let i = 0; i < 20; i++) assert.equal(may(0, 1000 + i), true);
  assert.equal(may(0, 2000), false);
  assert.equal(may(0, 62_000), true);
});
