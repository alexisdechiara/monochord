import { expect, test } from "@playwright/test";

/**
 * Utility / metadata routes — robots, sitemap, OG image, auth
 * provider catalogue. These don't render visible UI but absolutely
 * matter for SEO, social previews, and login wiring.
 */

test("utility: /robots.txt is served", async ({ request }) => {
  const r = await request.get("/robots.txt");
  expect(r.status()).toBe(200);
  const text = await r.text();
  expect(text).toContain("User-Agent");
  expect(text).toContain("Sitemap");
});

test("utility: /sitemap.xml lists at least the homepage", async ({ request }) => {
  const r = await request.get("/sitemap.xml");
  expect(r.status()).toBe(200);
  const xml = await r.text();
  expect(xml.startsWith("<?xml")).toBeTruthy();
  // The site URL from `metadataBase` is the canonical homepage entry.
  expect(xml).toMatch(/<loc>https?:\/\/[^<]+<\/loc>/);
});

test("utility: /opengraph-image is a PNG", async ({ request }) => {
  // `app/opengraph-image.tsx` is served at this path by Next 16. The
  // response should be a real image, not a 404 / HTML error page.
  const r = await request.get("/opengraph-image");
  expect(r.status()).toBeLessThan(400);
  const ct = r.headers()["content-type"] ?? "";
  expect(ct).toMatch(/image\//);
});

test("utility: NextAuth providers endpoint returns JSON", async ({ request }) => {
  const r = await request.get("/api/auth/providers");
  expect(r.status()).toBe(200);
  const json = await r.json();
  // We only configure the MusicBrainz provider — if that goes missing,
  // the login button breaks silently. Catch it here.
  expect(typeof json).toBe("object");
  expect(Object.keys(json).length).toBeGreaterThan(0);
});

test("utility: /api/health answers without calling anything upstream", async ({ request }) => {
  const r = await request.get("/api/health");
  expect(r.status()).toBe(200);
  expect((await r.json()).ok).toBe(true);
});

test("security: the owner-only API routes refuse any other account", async ({ request }) => {
  for (const route of ["recent-listens", "playing-now"]) {
    const r = await request.get(`/api/user/someone-else-entirely/${route}`);
    expect(r.status(), route).toBe(404);
  }
});

test("security: an entity URL with a malformed MBID is a plain 404", async ({ request }) => {
  for (const path of ["/artist/not-an-mbid", "/release-group/x", "/embed/track/1"]) {
    const r = await request.get(path);
    expect(r.status(), path).toBe(404);
  }
});
