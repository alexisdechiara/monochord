import { expect, test } from "@playwright/test";
import { streamed } from "./_helpers";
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
    // Off by default: back on, then first.
    await page.getByRole("listitem").filter({ hasText: "Top albums" }).getByLabel("Shown").check();
    // Top albums to the top with the arrow. Click until it's first (the arrow turns
    // off there): adding a block doesn't break this, and it also proves the page
    // answers clicks (hydrated) before the rest of the edits.
    const up = page.getByRole("button", { name: "Move Top albums up" });
    await expect(async () => {
      if (await up.isEnabled()) await up.click();
      await expect(up).toBeDisabled({ timeout: 50 });
    }).toPass({ intervals: [50], timeout: 15_000 });
    const genres = page.getByRole("listitem").filter({ hasText: "Genres" });
    await genres.getByLabel("Shown").uncheck();
    await page.getByLabel("Width of Top albums").selectOption("full");
    await page.getByRole("button", { name: "Wide" }).click();
    await page.getByLabel("Stats").uncheck();
    await page.getByRole("button", { name: "Save the layout" }).click();
    await expect(page.getByText("Layout saved")).toBeVisible();

    await page.goto("/");
    await streamed(page);
    const order = await page.locator("[data-block]").evaluateAll((els) =>
      els.map((e) => e.getAttribute("data-block")),
    );
    expect(order[0]).toBe("top-albums");
    expect(order).not.toContain("genres");
    const max = await page.evaluate(() =>
      getComputedStyle(document.documentElement).getPropertyValue("--page-max").trim(),
    );
    expect(max).toBe("96rem");
    await expect(page.getByRole("link", { name: "Stats", exact: true })).toHaveCount(0);
  });

  test("the blocks the default leaves off come back", async ({ page }) => {
    test.skip(process.env.E2E_BASE_URL !== undefined || process.env.E2E_LIVE === "1", "needs the stand-in's loves");
    await page.goto("/admin/layout");
    for (const name of ["Recent listens", "Latest loves"]) {
      await page.getByRole("listitem").filter({ hasText: name }).getByLabel("Shown").check();
    }
    await page.getByRole("button", { name: "Save the layout" }).click();
    await expect(page.getByText("Layout saved")).toBeVisible();
    await page.goto("/");
    await streamed(page);
    // As many latest loves as recent listens, so both cards end together.
    await expect(page.locator("#recent li")).toHaveCount(8);
    await expect(page.locator("#loves li")).toHaveCount(8);
  });

  test("a block can stay off phones", async ({ page }) => {
    // Three page loads; the overview waits on ListenBrainz when it is slow.
    test.slow();
    await page.goto("/admin/layout");
    // By role: while the page streams in, a hidden copy of the list is in the HTML too.
    await page.getByRole("listitem").filter({ hasText: "Listening calendar" }).getByLabel("On phones").uncheck();
    await page.getByRole("button", { name: "Save the layout" }).click();
    await expect(page.getByText("Layout saved")).toBeVisible();
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/");
    await streamed(page);
    await expect(page.locator('[data-block="calendar"]')).toBeHidden();
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto("/");
    await streamed(page);
    await expect(page.locator('[data-block="calendar"]')).toBeVisible();
  });

  test("reset restores the default arrangement", async ({ page }) => {
    await page.goto("/admin/layout");
    await page.getByRole("button", { name: "Go back to the default layout" }).click();
    await expect(page.getByText("Default layout restored")).toBeVisible();
    await page.goto("/");
    await streamed(page);
    const order = await page.locator("[data-block]").evaluateAll((els) =>
      els.map((e) => e.getAttribute("data-block")),
    );
    expect(order[0]).toBe(order.includes("now") ? "now" : "portrait");
    await expect(page.locator("style#monochord-layout")).toHaveCount(0);
  });

  test("the layout page fits a phone screen", async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 780 });
    await page.goto("/admin/layout");
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
    expect(overflow).toBe(false);
  });
});
