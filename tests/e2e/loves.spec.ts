import { test, expect } from "@playwright/test";

/** /loves opens on covers by year; the list keeps the dates and the row actions. */
test.skip(process.env.E2E_BASE_URL !== undefined || process.env.E2E_LIVE === "1", "needs the stand-in's loves");

test("loves open on covers grouped by year", async ({ page }) => {
  await page.goto("/loves");
  await expect(page.getByRole("heading", { name: /\d+ loved tracks?/ })).toBeVisible();
  const year = page.getByRole("region", { name: /^\d{4}$/ }).first();
  await expect(year.getByRole("listitem").first()).toBeVisible();
});

test("the list view keeps the loves' dates", async ({ page }) => {
  await page.goto("/loves");
  const list = page.getByRole("tab", { name: "List" });
  await expect(async () => {
    await list.click();
    await expect(page).toHaveURL(/view=list/, { timeout: 1000 });
  }).toPass();
  await expect(page.locator("main time").first()).toBeVisible();
  await expect(page.locator("#loved-artists")).toBeVisible();
});
