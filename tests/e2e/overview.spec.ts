import { expect, test } from "@playwright/test";
import { assertCleanRoute } from "./_helpers";

/**
 * Overview page, visitor journey. The history may still be empty on a
 * fresh CI boot, so this checks the page's structure (every card is
 * there, with a heading) rather than numbers.
 */
test("overview: every card renders for a visitor, with no write controls", async ({ page }) => {
  await assertCleanRoute(page, "/", { expectedText: /Monochord/i });
  for (const title of [
    "Recent listens",
    "Latest loves",
    "Your year, day by day",
    "Streaks and records",
    "Where your artists come from",
    "New from your artists",
    "Your listens, month by month",
    "When you listen",
    "Your genres",
    "Top artists",
    "Top albums",
  ]) {
    await expect(page.getByRole("heading", { level: 2, name: title })).toBeVisible();
  }
  // h1 (profile name) comes before every card heading.
  await expect(page.getByRole("heading", { level: 1 })).toHaveCount(1);
  // Visitors never get owner actions.
  await expect(page.getByRole("button", { name: /delete|unlove/i })).toHaveCount(0);
});
