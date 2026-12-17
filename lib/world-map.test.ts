// Run with: npm run test:unit   (node --test, native TypeScript)
import test from "node:test";
import assert from "node:assert/strict";
import { countryRows, mapLevel } from "./world-map.ts";
import { COUNTRY_PATHS, WORLD_MAP_HEIGHT, WORLD_MAP_WIDTH } from "./world-map-data.ts";

test("mapLevel: 0 for none, 4 for the top, log scale in between", () => {
  assert.equal(mapLevel(0, 100), 0);
  assert.equal(mapLevel(100, 100), 4);
  assert.equal(mapLevel(1, 1), 4);
  assert.equal(mapLevel(1, 300), 1);
  assert.ok(mapLevel(20, 300) >= 2);
});

test("countryRows sorts, merges and drops bad rows", () => {
  const rows = countryRows([
    { country: "FRA", artist_count: 10, listen_count: 50 },
    { country: "usa", artist_count: 12 },
    { country: "FRA", artist_count: 2, listen_count: 5 },
    { country: "", artist_count: 3 },
    { country: "GBR", artist_count: 0 },
  ]);
  assert.deepEqual(rows, [
    { country: "FRA", artists: 12, listens: 55 },
    { country: "USA", artists: 12, listens: null },
  ]);
});

test("the map data covers the big countries, inside the frame", () => {
  for (const c of ["FRA", "USA", "GBR", "JPN", "BRA", "CAN", "DEU", "AUS"]) assert.ok(COUNTRY_PATHS[c], c);
  assert.ok(!("ATA" in COUNTRY_PATHS));
  for (const d of Object.values(COUNTRY_PATHS)) {
    for (const [, x, y] of d.matchAll(/(-?\d+),(-?\d+)/g)) {
      assert.ok(Number(x) >= -1 && Number(x) <= WORLD_MAP_WIDTH + 1);
      assert.ok(Number(y) >= -1 && Number(y) <= WORLD_MAP_HEIGHT + 1);
    }
  }
});
