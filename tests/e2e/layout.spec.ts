import { expect, test, type Page } from "@playwright/test";
import { streamed } from "./_helpers";
import { signInAsOwner } from "./_owner";

/**
 * Layout editor: block order, visibility and widths reach the overview;
 * page width and hidden tabs reach every page; reset restores both.
 */
test.describe.configure({ mode: "serial" });

const inPreview = (page: Page, name: string) =>
  page.getByRole("group", { name: "Preview" }).getByRole("button", { name });

/** Click a block of the preview; again until the page answers (hydrated). */
async function select(page: Page, name: string) {
  await expect(async () => {
    await inPreview(page, name).click();
    await expect(page.getByRole("heading", { level: 3, name })).toBeVisible({ timeout: 200 });
  }).toPass({ timeout: 15_000 });
}

/** Bring back a hidden block, which selects it. */
async function show(page: Page, name: string) {
  await expect(async () => {
    if ((await inPreview(page, name).count()) === 0) {
      await page.getByRole("button", { name, exact: true }).click({ timeout: 500 });
    }
    await expect(inPreview(page, name)).toHaveAttribute("aria-pressed", "true", { timeout: 500 });
  }).toPass({ timeout: 15_000 });
}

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
    // Off by default: back on, then first. Showing it again also proves the page
    // answers clicks (hydrated) before the rest of the edits.
    await show(page, "Top albums");
    const earlier = page.getByRole("button", { name: "Earlier" });
    while (await earlier.isEnabled()) await earlier.click();
    await page.getByRole("button", { name: "Full width" }).click();
    await select(page, "Genres");
    await page.getByRole("button", { name: "Hide", exact: true }).click();
    await expect(page.getByRole("button", { name: "Genres" })).not.toHaveAttribute("aria-pressed");
    await page.getByRole("button", { name: "Wide" }).click();
    await page.getByLabel("Stats").uncheck();
    await page.getByRole("button", { name: "Save", exact: true }).click();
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
      await show(page, name);
    }
    await page.getByRole("button", { name: "Save", exact: true }).click();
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
    await select(page, "Listening calendar");
    await page.getByLabel("Show on phones").uncheck();
    await page.getByRole("button", { name: "Phone", exact: true }).click();
    await expect(page.locator('[data-layout-block="calendar"]')).toContainText("Hidden on phones");
    await page.getByRole("button", { name: "Save", exact: true }).click();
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

  test("a block is dragged to another's place, and Undo puts it back", async ({ page }) => {
    // Tall enough for both blocks: scrolling mid-drag would lose the first one.
    await page.setViewportSize({ width: 1280, height: 1600 });
    await page.goto("/admin/layout");
    const ids = () =>
      page.locator("[data-layout-block]").evaluateAll((els) => els.map((e) => e.getAttribute("data-layout-block")));
    await select(page, "Listening calendar");
    const before = await ids();
    const [first] = before;
    await page.locator('[data-layout-block="calendar"]').dragTo(page.locator(`[data-layout-block="${first}"]`));
    await expect.poll(async () => (await ids())[0]).toBe("calendar");
    await page.getByRole("button", { name: "Undo", exact: true }).click();
    expect(await ids()).toEqual(before);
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
