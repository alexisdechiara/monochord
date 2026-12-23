import { expect, test } from "@playwright/test";
import { STABLE_MBIDS } from "./_helpers";

/** On a phone the profile's pages are in a bar at the bottom, on every page. */
test.describe("bottom navigation", () => {
  test.use({ viewport: { width: 360, height: 740 } });

  test("goes from page to page and says where you are", async ({ page }) => {
    await page.goto("/");
    const nav = page.getByRole("navigation", { name: "Profile sections" });
    // One set of tabs, not the desktop's too.
    await expect(nav).toHaveCount(1);
    const box = (await nav.boundingBox())!;
    expect(Math.round(box.y + box.height)).toBe(740);
    for (const link of await nav.getByRole("link").all()) {
      const b = (await link.boundingBox())!;
      expect(Math.min(b.width, b.height)).toBeGreaterThanOrEqual(44);
    }
    await expect(nav.getByRole("link", { name: "Home" })).toHaveAttribute("aria-current", "page");
    await nav.getByRole("link", { name: "Listens" }).click();
    await expect(page).toHaveURL(/\/listens$/);
    await expect(nav.getByRole("link", { name: "Listens" })).toHaveAttribute("aria-current", "page");
    await expect(nav.getByRole("link", { name: "Home" })).not.toHaveAttribute("aria-current");
  });

  test("never covers the end of the page", async ({ page }) => {
    await page.goto(`/artist/${STABLE_MBIDS.artist}`);
    const nav = page.getByRole("navigation", { name: "Profile sections" });
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    const last = page.locator("footer a").last();
    await expect
      .poll(async () => {
        await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
        const a = (await last.boundingBox())!;
        return a.y + a.height <= (await nav.boundingBox())!.y;
      })
      .toBe(true);
  });

  test("leaves room for the tabs on a large screen", async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto("/");
    const nav = page.getByRole("navigation", { name: "Profile sections" });
    await expect(nav).toHaveCount(1);
    expect((await nav.boundingBox())!.y).toBeLessThan(200);
  });
});
