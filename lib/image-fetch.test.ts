import assert from "node:assert/strict";
import { test } from "node:test";

import sharp from "sharp";

import { encodeImage } from "./image-encode.ts";
import { fetchImageSource } from "./image-fetch.ts";

const png = () =>
  sharp({ create: { width: 1000, height: 1000, channels: 3, background: { r: 10, g: 120, b: 200 } } })
    .png()
    .toBuffer();

const redirect = (location: string) => new Response(null, { status: 307, headers: { location } });

test("follows trusted redirects and converts to a smaller AVIF", async () => {
  const body = await png();
  const seen: string[] = [];
  const source = await fetchImageSource("https://coverartarchive.org/release/x/front-500", async (url) => {
    seen.push(url);
    return url.includes("coverartarchive")
      ? redirect("https://ia800.us.archive.org/items/x.png")
      : new Response(new Uint8Array(body), { headers: { "content-type": "image/png" } });
  });
  assert.equal(seen.length, 2);
  const avif = await encodeImage(source, "avif", 320);
  assert.equal(avif.subarray(4, 12).toString("latin1"), "ftypavif");
  const meta = await sharp(avif).metadata();
  assert.equal(meta.width, 320);
  assert.ok(avif.byteLength < body.byteLength);
});

test("refuses a redirect to an untrusted host, non-images and endless redirects", async () => {
  await assert.rejects(
    fetchImageSource("https://coverartarchive.org/x", async () => redirect("http://169.254.169.254/latest")),
    /untrusted host/,
  );
  await assert.rejects(
    fetchImageSource("https://upload.wikimedia.org/x", async () => new Response("<html>", { headers: { "content-type": "text/html" } })),
    /not an image/,
  );
  await assert.rejects(
    fetchImageSource("https://coverartarchive.org/x", async () => redirect("https://coverartarchive.org/x")),
    /too many redirects/,
  );
});
