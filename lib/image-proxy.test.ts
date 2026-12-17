import assert from "node:assert/strict";
import { test } from "node:test";

import { cachedImageSrc, imageWidth, isCacheableImageUrl, parseImageRequest } from "./image-proxy.ts";

test("only https pictures on trusted hosts are cached", () => {
  assert.equal(isCacheableImageUrl("https://coverartarchive.org/release/x/front-250"), true);
  assert.equal(isCacheableImageUrl("https://ia800.us.archive.org/1/items/a.jpg"), true);
  assert.equal(isCacheableImageUrl("https://upload.wikimedia.org/a.jpg"), true);
  assert.equal(isCacheableImageUrl("https://is1-ssl.mzstatic.com/a.jpg"), true);
  assert.equal(isCacheableImageUrl("https://e-cdns-images.dzcdn.net/a.jpg"), true);
  assert.equal(isCacheableImageUrl("http://coverartarchive.org/a.jpg"), false);
  assert.equal(isCacheableImageUrl("https://coverartarchive.org.evil.com/a.jpg"), false);
  assert.equal(isCacheableImageUrl("https://evilarchive.org/a.jpg"), false);
  assert.equal(isCacheableImageUrl("https://user:pw@upload.wikimedia.org/a.jpg"), false);
  assert.equal(isCacheableImageUrl("https://upload.wikimedia.org:8443/a.jpg"), false);
  assert.equal(isCacheableImageUrl("https://localhost/a.jpg"), false);
  assert.equal(isCacheableImageUrl("/media/abc"), false);
});

test("widths round up to a stored size", () => {
  assert.equal(imageWidth(10), 96);
  assert.equal(imageWidth(96), 96);
  assert.equal(imageWidth(97), 160);
  assert.equal(imageWidth(5000), 640);
});

test("cachedImageSrc wraps trusted URLs and leaves the rest", () => {
  const src = "https://coverartarchive.org/release/abc/front-250";
  assert.equal(cachedImageSrc(src, 48), `/img?w=96&u=${encodeURIComponent(src)}`);
  assert.equal(cachedImageSrc("https://example.com/a.png", 48), "https://example.com/a.png");
  const parsed = parseImageRequest(new URL(`http://x${cachedImageSrc(src, 240)}`).searchParams);
  assert.deepEqual(parsed, { url: src, width: 640 });
  assert.equal(parseImageRequest(new URLSearchParams({ u: src, w: "123" })), null);
  assert.equal(parseImageRequest(new URLSearchParams({ u: "https://example.com/a", w: "96" })), null);
});
