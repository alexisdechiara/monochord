import { expect, test } from "@playwright/test";
import { signInAsOwner } from "./_owner";

/**
 * First-run personalisation (/welcome), the main colour swatches and the
 * password sign-in. The flow is walked with "Skip" so the shared test
 * instance keeps its look for the other specs.
 */

test("visitors can't open the welcome screen", async ({ page }) => {
  await page.goto("/welcome");
  await expect(page).toHaveURL(/\/login/);
});

test.describe("welcome, as the owner", () => {
  test.beforeEach(async ({ context, baseURL }) => {
    const ok = await signInAsOwner(context, baseURL!);
    test.skip(!ok, "AUTH_SECRET and OWNER_USERNAME are needed to sign in as the owner");
  });

  test("theme step: presets, split swatches, adaptive switch, then layout and finish", async ({ page }) => {
    await page.goto("/welcome");
    await expect(page.getByRole("heading", { name: "Make it yours" })).toBeVisible();

    const swatches = page.getByRole("radiogroup", { name: "Colour swatches" });
    const violet = swatches.getByRole("radio", { name: /Monochord violet/ });
    await violet.click();
    await expect(violet).toHaveAttribute("aria-checked", "true");
    // Each dot shows light and dark halves.
    const dot = violet.locator("span").first();
    expect(await dot.evaluate((el) => getComputedStyle(el).backgroundImage)).toContain("linear-gradient");

    await swatches.getByRole("radio", { name: "Colour #0f9d9a" }).click();
    await expect(swatches.getByRole("radio", { name: "Colour #0f9d9a" })).toHaveAttribute("aria-checked", "true");
    await expect(violet).toHaveAttribute("aria-checked", "false");

    const adaptive = page.getByRole("switch", { name: "Adaptive colours" });
    const before = await adaptive.getAttribute("aria-checked");
    await adaptive.click();
    await expect(adaptive).not.toHaveAttribute("aria-checked", before!);

    await page.getByRole("button", { name: "Skip" }).click();
    await expect(page).toHaveURL(/\/welcome\?step=layout/);
    await expect(page.getByRole("heading", { name: "Overview layout" })).toBeVisible();
    await page.getByRole("button", { name: "Finish" }).click();
    await expect(page).toHaveURL(/\/$/);
  });

  test("the appearance page has the adaptive switch and the swatches", async ({ page }) => {
    await page.goto("/admin/appearance");
    await expect(page.getByRole("switch", { name: "Adaptive colours" })).toBeVisible();
    await page.getByRole("tab", { name: "Simple" }).click();
    await expect(page.getByRole("radiogroup", { name: "Colour swatches" })).toBeVisible();
  });

  test("no sideways scrolling on a phone", async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 800 });
    for (const path of ["/welcome", "/welcome?step=layout"]) {
      await page.goto(path);
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      expect(overflow, path).toBeLessThanOrEqual(1);
    }
  });
});

test.describe("password sign-in", () => {
  test.skip(!process.env.ADMIN_PASSWORD || !process.env.OWNER_USERNAME, "ADMIN_PASSWORD and OWNER_USERNAME are needed");

  test("a wrong password is refused, the right one signs in", async ({ page }) => {
    await page.goto("/login");
    await page.getByLabel("User name").fill(process.env.OWNER_USERNAME!);
    await page.getByLabel("Password").fill("definitely-not-it");
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await expect(page.getByText("Wrong name or password")).toBeVisible();

    await page.getByLabel("User name").fill(process.env.OWNER_USERNAME!);
    await page.getByLabel("Password").fill(process.env.ADMIN_PASSWORD!);
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await expect(page).not.toHaveURL(/\/login/);
    await page.goto("/");
    await expect(page.getByRole("button", { name: "Customize" })).toBeVisible();
  });
});
