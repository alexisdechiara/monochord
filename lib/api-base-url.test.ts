import assert from "node:assert/strict";
import { test } from "node:test";
import { apiBaseUrl } from "./api-base-url.ts";

const OFFICIAL = "https://musicbrainz.org";

test("the environment's URL wins, without its trailing slashes", () => {
  assert.equal(apiBaseUrl(" http://127.0.0.1:4010// ", OFFICIAL), "http://127.0.0.1:4010");
});

test("nothing set, or not an http(s) URL: the official server", () => {
  for (const value of [undefined, "", "  ", "musicbrainz.org", "file:///etc/passwd"]) {
    assert.equal(apiBaseUrl(value, OFFICIAL), OFFICIAL);
  }
});
