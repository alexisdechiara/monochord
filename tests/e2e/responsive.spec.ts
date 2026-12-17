import { expect, test } from "@playwright/test";
import { assertCleanRoute } from "./_helpers";

/**
 * Phone pass and the Stats period picker. The history may be empty on a
 * fresh CI boot, so this checks layout and navigation, not numbers.
 */
const PROFILE_ROUTES = ["/", "/listens", "/stats", "/loves"];

test.describe("phone width", () => {
  test.use({ viewport: { width: 360, height: 800 } });

  for (const route of PROFILE_ROUTES) {
    test(`${route} never scrolls sideways at 360 px`, async ({ page }) => {
      await assertCleanRoute(page, route);
      const { scroll, client } = await page.evaluate(() => ({
        scroll: document.documentElement.scrollWidth,
        client: document.documentElement.clientWidth,
      }));
      expect(scroll).toBeLessThanOrEqual(client);
    });
  }

  test("stats: one period button lists every period", async ({ page }) => {
    await assertCleanRoute(page, "/stats");
    const picker = page.getByRole("button", { name: /Period:/ });
    await expect(picker).toBeVisible();
    await picker.click();
    await expect(page.getByRole("menuitemradio", { name: "All time" })).toBeVisible();
  });
});

test("stats: a period link changes the URL and keeps one h1", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await assertCleanRoute(page, "/stats");
  await page.getByRole("link", { name: "All time" }).first().click();
  await expect(page).toHaveURL(/period=all_time/);
  await expect(page.getByRole("heading", { level: 1 })).toHaveCount(1);
});

test("old ?range= links still work", async ({ page }) => {
  await assertCleanRoute(page, "/stats?range=this_month");
  await expect(page.getByRole("heading", { level: 1 })).toHaveCount(1);
});
