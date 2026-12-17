import { test } from "node:test";
import assert from "node:assert/strict";
import { clipText, pickAudioDbBio, toAudioDbArtist } from "./audiodb.ts";

test("toAudioDbArtist keeps id, https images and non-empty bios", () => {
  const a = toAudioDbArtist({
    idArtist: "111239",
    strArtistLogo: "http://r2.theaudiodb.com/images/media/artist/logo/x.png",
    strArtistBanner: "javascript:alert(1)",
    strBiographyEN: "  English bio. ",
    strBiographyFR: "",
    strBiographyDE: null,
  });
  assert.deepEqual(a, {
    id: "111239",
    logo: "https://r2.theaudiodb.com/images/media/artist/logo/x.png",
    banner: null,
    bios: { EN: "English bio." },
  });
});

test("toAudioDbArtist rejects a record without a numeric id", () => {
  assert.equal(toAudioDbArtist({ idArtist: "abc" }), null);
  assert.equal(toAudioDbArtist({}), null);
});

test("pickAudioDbBio prefers the visitor's language, then English", () => {
  const a = { id: "1", logo: null, banner: null, bios: { EN: "Hello.", FR: "Bonjour." } };
  assert.deepEqual(pickAudioDbBio(a, "fr-FR"), { text: "Bonjour.", lang: "fr" });
  assert.deepEqual(pickAudioDbBio(a, "de"), { text: "Hello.", lang: "en" });
  assert.equal(pickAudioDbBio({ ...a, bios: { DE: "Hallo." } }, "fr"), null);
});

test("clipText cuts at a sentence end", () => {
  const text = "One sentence here. Two sentence here. Three sentence here.";
  assert.equal(clipText(text, 45), "One sentence here. Two sentence here.");
  assert.equal(clipText("short", 45), "short");
  assert.ok(clipText("word ".repeat(40), 50).endsWith("…"));
});
