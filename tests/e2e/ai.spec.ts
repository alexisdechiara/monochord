import { expect, test } from "@playwright/test";
import { streamed } from "./_helpers";
import { signInAsOwner } from "./_owner";

/**
 * Optional AI (/admin/ai): owner-only, works with no key (every usage
 * off, a "no key" note), shows the token / cost counter, and fits a
 * phone. No call is made: the suite never has a key.
 */

test("visitors are sent to sign in", async ({ page }) => {
  await page.goto("/admin/ai");
  await expect(page).toHaveURL(/\/login/);
});

test.describe("as the owner", () => {
  test.beforeEach(async ({ context, baseURL }) => {
    const ok = await signInAsOwner(context, baseURL!);
    test.skip(!ok, "AUTH_SECRET and OWNER_USERNAME are needed to sign in as the owner");
  });

  test("the AI page works without a key", async ({ page }) => {
    await page.goto("/admin/ai");
    await streamed(page);
    await expect(page.getByRole("heading", { name: "AI usage" })).toBeVisible();
    await expect(page.getByText("Estimated cost")).toBeVisible();
    await expect(page.getByRole("status").filter({ hasText: "No key" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Test the connection" })).toBeDisabled();
    // Usages start off; planned ones can't be turned on.
    const lyrics = page.getByRole("switch", { name: "Turn on Lyric themes" });
    await expect(lyrics).toHaveAttribute("aria-checked", "false");
  });

  test("a usage's settings save", async ({ page }) => {
    await page.goto("/admin/ai");
    const card = page.getByRole("article").filter({ hasText: "Lyric themes" });
    await card.getByText("Settings").click();
    await card.getByLabel("Monthly cap (tokens)").fill("123456");
    await card.getByRole("button", { name: "Save" }).click();
    await expect(page.getByText("Usage saved.")).toBeVisible();
    await page.reload();
    await card.getByText("Settings").click();
    await expect(card.getByLabel("Monthly cap (tokens)")).toHaveValue("123456");
  });

  test("no sideways scroll on a phone", async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 800 });
    await page.goto("/admin/ai");
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow).toBeLessThanOrEqual(1);
  });
});
