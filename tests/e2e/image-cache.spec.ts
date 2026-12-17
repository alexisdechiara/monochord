import { expect, test } from "@playwright/test";

/** /img: local AVIF copies of remote covers and photos. */
test.describe("image cache", () => {
  test("refuses untrusted hosts and odd widths", async ({ request }) => {
    const bad = [
      "/img?w=96&u=" + encodeURIComponent("https://example.com/a.png"),
      "/img?w=96&u=" + encodeURIComponent("http://coverartarchive.org/a.png"),
      "/img?w=97&u=" + encodeURIComponent("https://coverartarchive.org/a.png"),
      "/img",
    ];
    for (const path of bad) {
      const res = await request.get(path, { maxRedirects: 0 });
      expect(res.status(), path).toBe(400);
    }
  });

  test("sends the browser to the original until the copy exists", async ({ request }) => {
    const src = `https://coverartarchive.org/release/00000000-0000-0000-0000-${Date.now().toString().padStart(12, "0")}/front-250`;
    const res = await request.get(`/img?w=96&u=${encodeURIComponent(src)}`, { maxRedirects: 0 });
    expect(res.status()).toBe(307);
    expect(res.headers()["location"]).toBe(src);
    expect(res.headers()["cache-control"]).toBe("no-store");
  });
});
