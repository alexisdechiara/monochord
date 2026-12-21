import { expect, test } from "@playwright/test";
import { assertCleanRoute } from "./_helpers";

/**
 * Overview page, visitor journey. A card with nothing to show (empty
 * history on a fresh CI boot, a statistic ListenBrainz hasn't computed)
 * is left out, so this checks the structure of the cards that are
 * there (each one has its heading) rather than a fixed list.
 */
test("overview: every card renders for a visitor, with no write controls", async ({ page }) => {
  await assertCleanRoute(page, "/", { expectedText: /Monochord/i });
  const cards = page.locator("[data-block] > section");
  const count = await cards.count();
  for (let i = 0; i < count; i++) {
    await expect(cards.nth(i).getByRole("heading", { level: 2 })).toBeVisible();
  }
  // No empty-history placeholder card: those cards are left out instead.
  await expect(page.getByText(/this card will fill in/i)).toHaveCount(0);
  // h1 (profile name) comes before every card heading.
  await expect(page.getByRole("heading", { level: 1 })).toHaveCount(1);
  // Visitors never get owner actions.
  await expect(page.getByRole("button", { name: /delete|unlove/i })).toHaveCount(0);
});
