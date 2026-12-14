// Run with: npm run test:unit   (node --test, native TypeScript)
import test from "node:test";
import assert from "node:assert/strict";
import { defaultLocale, matchAcceptLanguage, resolveLocale } from "./config.ts";

test("matchAcceptLanguage picks the highest-weighted supported language", () => {
  assert.equal(matchAcceptLanguage("fr-FR,fr;q=0.9,en;q=0.8"), "fr");
  assert.equal(matchAcceptLanguage("de-DE,en;q=0.5,fr;q=0.7"), "fr");
  assert.equal(matchAcceptLanguage("en-US"), "en");
  assert.equal(matchAcceptLanguage("de,es"), null);
  assert.equal(matchAcceptLanguage(""), null);
  assert.equal(matchAcceptLanguage(null), null);
  assert.equal(matchAcceptLanguage("fr;q=0,en"), "en");
});

test("resolveLocale prefers a valid cookie, then the header, then the fallback", () => {
  assert.equal(resolveLocale("en", "fr-FR", "fr"), "en");
  assert.equal(resolveLocale("xx", "fr-FR", "en"), "fr");
  assert.equal(resolveLocale(undefined, "de", "fr"), "fr");
});

test("defaultLocale reads DEFAULT_LOCALE and falls back to English", () => {
  assert.equal(defaultLocale("fr"), "fr");
  assert.equal(defaultLocale(" FR "), "fr");
  assert.equal(defaultLocale("de"), "en");
  assert.equal(defaultLocale(undefined), "en");
});
