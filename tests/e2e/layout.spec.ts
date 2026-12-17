import { expect, test } from "@playwright/test";
import { signInAsOwner } from "./_owner";

/**
 * Layout editor: block order, visibility and widths reach the overview;
 * page width and hidden tabs reach every page; reset restores both.
 */
test.describe.configure({ mode: "serial" });

test.describe("layout editor", () => {
  test.beforeEach(async ({ context, baseURL }) => {
    const ok = await signInAsOwner(context, baseURL!);
    test.skip(!ok, "AUTH_SECRET and OWNER_USERNAME are needed to sign in as the owner");
  });

  test.afterAll(async ({ browser, baseURL }) => {
    const context = await browser.newContext();
    if (!(await signInAsOwner(context, baseURL!))) return;
    const page = await context.newPage();
    await page.goto("/admin/layout");
    const reset = page.getByRole("button", { name: "Go back to the default layout" });
    if (await reset.isVisible()) {
      await reset.click();
      await expect(page.getByText("Default layout restored")).toBeVisible();
    }
    await context.close();
  });

  test("order, visibility, width and tabs reach the site", async ({ page }) => {
    await page.goto("/admin/layout");
    // Top albums to the top, three clicks at a time would be slow: use the arrows.
    // Click until it's first (the up arrow turns off there), so adding a block doesn't break this.
    const up = page.getByRole("button", { name: "Move Top albums up" });
    for (let i = 0; i < 20 && (await up.isEnabled()); i++) await up.click();
    const hours = page.locator("li", { hasText: "Time of day" });
    await hours.getByLabel("Shown").uncheck();
    await page.getByLabel("Width of Top albums").selectOption("full");
    await page.getByRole("button", { name: "Wide" }).click();
    await page.getByLabel("Stats").uncheck();
    await page.getByRole("button", { name: "Save the layout" }).click();
    await expect(page.getByText("Layout saved")).toBeVisible();

    await page.goto("/");
    const order = await page.locator("[data-block]").evaluateAll((els) =>
      els.map((e) => e.getAttribute("data-block")),
    );
    expect(order[0]).toBe("top-albums");
    expect(order).not.toContain("hours");
    const max = await page.evaluate(() =>
      getComputedStyle(document.documentElement).getPropertyValue("--page-max").trim(),
    );
    expect(max).toBe("96rem");
    await expect(page.getByRole("link", { name: "Stats", exact: true })).toHaveCount(0);
  });

  test("a block can stay off phones", async ({ page }) => {
    // Three page loads; the overview waits on ListenBrainz when it is slow.
    test.slow();
    await page.goto("/admin/layout");
    await page.locator("li", { hasText: "Listening calendar" }).getByLabel("On phones").uncheck();
    await page.getByRole("button", { name: "Save the layout" }).click();
    await expect(page.getByText("Layout saved")).toBeVisible();
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/");
    await expect(page.locator('[data-block="calendar"]')).toBeHidden();
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto("/");
    await expect(page.locator('[data-block="calendar"]')).toBeVisible();
  });

  test("reset restores the default arrangement", async ({ page }) => {
    await page.goto("/admin/layout");
    await page.getByRole("button", { name: "Go back to the default layout" }).click();
    await expect(page.getByText("Default layout restored")).toBeVisible();
    await page.goto("/");
    const order = await page.locator("[data-block]").evaluateAll((els) =>
      els.map((e) => e.getAttribute("data-block")),
    );
    expect(order[0]).toBe(order.includes("kpis") ? "kpis" : "recent");
    await expect(page.locator("style#monochord-layout")).toHaveCount(0);
  });

  test("the layout page fits a phone screen", async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 780 });
    await page.goto("/admin/layout");
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
    expect(overflow).toBe(false);
  });
});
