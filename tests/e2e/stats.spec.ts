import { test, expect } from "@playwright/test";

/** /stats opens on a sentence, then its cards. */
test("the stats page opens on a sentence, then its cards", async ({ page }) => {
  await page.goto("/stats?period=this_year");
  await expect(page.locator("#main").getByText(/listens? in \d{4},/)).toBeVisible();
  for (const id of ["over-time", "when", "week-hours", "top-artists", "top-tracks", "top-albums", "race", "fading", "genres", "origins"]) {
    await expect(page.locator(`section#${id}`).getByRole("heading", { level: 3 })).toBeVisible();
  }
  // A visitor reads about someone else.
  const clock = page.getByRole("region", { name: "When they listen" });
  await expect(clock.getByText(/Peak at/)).toBeAttached();
});

test("the activity chart switches measure in place", async ({ page }) => {
  await page.goto("/stats?period=this_year");
  const artists = page.getByRole("tab", { name: /^Artists/ });
  await expect(async () => {
    await artists.click();
    await expect(artists).toHaveAttribute("aria-selected", "true", { timeout: 1000 });
  }).toPass();
});
