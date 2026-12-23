import { test, expect } from "@playwright/test";

/** /stats says its conclusion first, then four figures, then the charts. */
test("the stats page opens on a sentence and four figures", async ({ page }) => {
  await page.goto("/stats?period=this_year");
  await expect(page.locator("#main").getByText(/listens? in \d{4},/)).toBeVisible();
  const figures = page.getByRole("region", { name: "In short" });
  await expect(figures.getByText("of music")).toBeVisible();
  // A visitor reads about someone else.
  await expect(figures.getByText("their peak hour")).toBeVisible();
  await expect(figures.getByRole("link")).toHaveCount(1);
});

test("the activity chart switches measure in place", async ({ page }) => {
  await page.goto("/stats?period=this_year");
  const artists = page.getByRole("tab", { name: "Artists" });
  await expect(async () => {
    await artists.click();
    await expect(artists).toHaveAttribute("aria-selected", "true", { timeout: 1000 });
  }).toPass();
});
