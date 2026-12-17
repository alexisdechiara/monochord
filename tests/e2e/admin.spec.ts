import { expect, test } from "@playwright/test";
import { signInAsOwner } from "./_owner";

/**
 * Admin space: visitors are sent to sign in; the owner sees every
 * section, can save the instance settings and make a backup, and no
 * admin page scrolls sideways on a phone.
 */

test.describe("admin, as a visitor", () => {
  test("every admin page sends to the sign-in page", async ({ page }) => {
    for (const path of ["/admin", "/admin/instance", "/admin/data"]) {
      await page.goto(path);
      await expect(page).toHaveURL(/\/login/);
    }
  });

  test("backups can't be downloaded", async ({ request }) => {
    const res = await request.get("/admin/backups/monochord-2026-01-01.db", { maxRedirects: 0 });
    expect(res.status()).toBe(404);
  });

  test("the history can't be exported", async ({ request }) => {
    for (const f of ["csv", "json"]) {
      const res = await request.get(`/admin/export/${f}`, { maxRedirects: 0 });
      expect(res.status()).toBe(404);
    }
  });

  test("the header has no admin button", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByRole("button", { name: "Customize" })).toHaveCount(0);
  });
});

test.describe("admin, as the owner", () => {
  test.beforeEach(async ({ context, baseURL }) => {
    const ok = await signInAsOwner(context, baseURL!);
    test.skip(!ok, "AUTH_SECRET and OWNER_USERNAME are needed to sign in as the owner");
  });

  test("the header links to the admin space", async ({ page }) => {
    await page.goto("/");
    await page.getByRole("button", { name: "Customize" }).click();
    await expect(page).toHaveURL(/\/admin\//);
    await expect(page.getByRole("heading", { name: "Customize your Monochord" })).toBeVisible();
  });

  test("instance settings save", async ({ page }) => {
    await page.goto("/admin/instance");
    await expect(page.getByLabel("Time zone")).toBeVisible();
    await page.getByRole("button", { name: "Save", exact: true }).click();
    await expect(page.getByText("Settings saved")).toBeVisible();
  });

  test("the history exports as CSV and JSON", async ({ page }) => {
    const csv = await page.request.get("/admin/export/csv");
    expect(csv.status()).toBe(200);
    expect(csv.headers()["content-type"]).toContain("text/csv");
    expect(csv.headers()["content-disposition"]).toMatch(/attachment; filename="monochord-.+-listens-\d{4}-\d{2}-\d{2}\.csv"/);
    expect((await csv.text()).replace(/^\uFEFF/, "")).toMatch(/^listened_at,listened_at_unix,artist,track/);
    const json = await page.request.get("/admin/export/json");
    expect(json.status()).toBe(200);
    expect(Array.isArray(JSON.parse(await json.text()))).toBe(true);
    expect((await page.request.get("/admin/export/xml")).status()).toBe(404);
  });

  test("the artists followed for new releases can be set", async ({ page }) => {
    await page.goto("/admin/data");
    await page.getByLabel("Follow").selectOption("min");
    await page.getByLabel("Minimum listens (all time)").fill("25");
    await page.getByRole("button", { name: "Save", exact: true }).click();
    await expect(page.getByText(/Saved: the releases/)).toBeVisible();
    await page.reload();
    await expect(page.getByLabel("Follow")).toHaveValue("min");
    // Back to the default so other specs see the usual setup.
    await page.getByLabel("Follow").selectOption("top");
    await page.getByLabel("How many artists").fill("50");
    await page.getByRole("button", { name: "Save", exact: true }).click();
    await expect(page.getByText(/Saved: the releases/)).toBeVisible();
  });

  test("a backup can be made and downloaded", async ({ page }) => {
    await page.goto("/admin/data");
    await expect(page.getByRole("heading", { name: "Listening history" })).toBeVisible();
    await page.getByRole("button", { name: "Back up", exact: true }).click();
    await expect(page.getByText("Backup made")).toBeVisible();
    const link = page.getByRole("link", { name: /Download/ }).first();
    await expect(link).toBeVisible();
    const href = await link.getAttribute("href");
    const res = await page.request.get(href!);
    expect(res.status()).toBe(200);
    expect(res.headers()["content-disposition"]).toContain("attachment");
  });

  test("admin pages fit a phone screen", async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 780 });
    for (const path of ["/admin/instance", "/admin/data"]) {
      await page.goto(path);
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth > window.innerWidth,
      );
      expect(overflow, path).toBe(false);
    }
  });
});
