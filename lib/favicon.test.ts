import test from "node:test";
import assert from "node:assert/strict";
import { faviconHost, hasNoFavicon } from "./favicon.ts";

test("authority-file hosts have no favicon", () => {
  assert.equal(hasNoFavicon("viaf.org"), true);
  assert.equal(hasNoFavicon("www.viaf.org"), true);
  assert.equal(hasNoFavicon("d-nb.info"), true);
  assert.equal(hasNoFavicon("musique.qub.ca"), true);
});

test("ordinary hosts keep their favicon", () => {
  assert.equal(hasNoFavicon("bandcamp.com"), false);
  assert.equal(hasNoFavicon("notviaf.org"), false);
  assert.equal(faviconHost("artist.bandcamp.com"), "bandcamp.com");
});
