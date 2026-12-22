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

test("utility: the site can be installed as an app", async ({ page, request }) => {
  await page.goto("/login");
  await expect(page.locator('link[rel="manifest"]')).toHaveAttribute("href", /manifest\.webmanifest/);
  await expect(page.locator('meta[name="theme-color"]')).toHaveCount(1);
  const r = await request.get("/manifest.webmanifest", { headers: { "Accept-Language": "fr" } });
  expect(r.status()).toBe(200);
  const manifest = await r.json();
  expect(manifest).toMatchObject({ name: "Monochord", lang: "fr", display: "standalone", start_url: "/" });
  expect(manifest.icons.map((i: { purpose: string }) => i.purpose)).toContain("maskable");
  for (const icon of manifest.icons as Array<{ src: string; sizes: string }>) {
    const png = await request.get(icon.src);
    expect(png.headers()["content-type"], icon.src).toBe("image/png");
    // Width and height from the PNG header.
    const bytes = await png.body();
    expect(`${bytes.readUInt32BE(16)}x${bytes.readUInt32BE(20)}`).toBe(icon.sizes);
  }
});

test("utility: /sitemap.xml lists at least the homepage", async ({ request }) => {
  const r = await request.get("/sitemap.xml");
  expect(r.status()).toBe(200);
  const xml = await r.text();
  expect(xml.startsWith("<?xml")).toBeTruthy();
  // The site URL from `metadataBase` is the canonical homepage entry.
  expect(xml).toMatch(/<loc>https?:\/\/[^<]+<\/loc>/);
});

for (const path of ["/og/overview.png", "/og/stats.png", "/og/relations.png?format=square", "/og/card/top-artists.png?period=30d"]) {
  test(`utility: ${path} is a PNG`, async ({ request }) => {
    // Preview images are drawn from the cached history only: a real
    // image even when the history is empty, never a 404 / HTML page.
    const r = await request.get(path);
    expect(r.status()).toBeLessThan(400);
    expect(r.headers()["content-type"] ?? "").toMatch(/image\/png/);
  });
}

test("utility: a shared card renders alone for an iframe", async ({ request }) => {
  const r = await request.get("/embed/card/top-artists?period=all&theme=dark");
  expect(r.status()).toBe(200);
  expect(await r.text()).toContain("embed-theme-dark");
  expect((await request.get("/embed/card/nope")).status()).toBe(404);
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

test("security: a visitor learns that ListenBrainz fails, never the technical message", async ({
  request,
}) => {
  // Make the server call ListenBrainz at least once, whatever it answers.
  await request.get("/listens");
  const r = await request.get("/api/upstream-status");
  expect(r.status()).toBe(200);
  expect(r.headers()["cache-control"] ?? "").toContain("no-store");
  const { listenbrainz } = await r.json();
  expect(["ok", "unstable", "down"]).toContain(listenbrainz.state);
  expect(listenbrainz.detailed).toBe(false);
  for (const failure of listenbrainz.failures) {
    // No endpoint (it names the owner), error code or message.
    expect(Object.keys(failure).sort()).toEqual(["at", "count", "firstAt", "kind", "status"]);
  }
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
