// Run with: npm run test:unit   (node --test, native TypeScript)
import test from "node:test";
import assert from "node:assert/strict";
import { elides, nameParams } from "./elision.ts";

test("elides before a vowel, an accented vowel or an h", () => {
  assert.equal(elides("alexisdechiara"), "yes");
  assert.equal(elides("Adèle Castillon"), "yes");
  assert.equal(elides("Élodie"), "yes");
  assert.equal(elides("Hugo"), "yes");
  assert.equal(elides("  Ysé"), "yes");
});

test("keeps de before a consonant, a digit or nothing", () => {
  assert.equal(elides("Pomme"), "no");
  assert.equal(elides("2pac"), "no");
  assert.equal(elides(""), "no");
});

test("nameParams carries the name and the elision", () => {
  assert.deepEqual(nameParams("owner", "alexisdechiara"), { owner: "alexisdechiara", elide: "yes" });
});
