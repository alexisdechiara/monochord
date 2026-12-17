import { expect, test } from "@playwright/test";
import { signInAsOwner } from "./_owner";

/**
 * Theme builder: a preset applied in the admin reaches every page as
 * one <style>, an imported shadcn block opens in the editor, and the
 * Monochord theme comes back with one click or `?default-theme=1`.
 */
test.describe.configure({ mode: "serial" });

test.describe("theme builder", () => {
  test.beforeEach(async ({ context, baseURL }) => {
    const ok = await signInAsOwner(context, baseURL!);
    test.skip(!ok, "AUTH_SECRET and OWNER_USERNAME are needed to sign in as the owner");
  });

  test.afterAll(async ({ browser, baseURL }) => {
    // Leave the instance on its default look for the other specs.
    const context = await browser.newContext();
    if (!(await signInAsOwner(context, baseURL!))) return;
    const page = await context.newPage();
    await page.goto("/admin/appearance");
    const reset = page.getByRole("button", { name: "Go back to the Monochord theme" });
    if (await reset.isVisible()) {
      await reset.click();
      await expect(page.getByText("Monochord theme restored")).toBeVisible();
    }
    await context.close();
  });

  test("a preset applies to every page, and the default comes back", async ({ page }) => {
    await page.goto("/admin/appearance");
    await page.getByRole("button", { name: /Ocean/ }).click();
    await expect(page.getByText("All text stays readable")).toBeVisible();
    await page.getByRole("button", { name: "Apply to the whole site" }).click();
    await expect(page.getByText("Theme applied")).toBeVisible();

    await page.goto("/");
    const css = await page.locator("style#monochord-theme").textContent();
    expect(css).toContain("--font-sans:var(--font-inter)");
    const radius = await page.evaluate(() =>
      getComputedStyle(document.documentElement).getPropertyValue("--radius").trim(),
    );
    expect(radius).toBe("0.75rem");

    // Safe mode: this browser sees the default theme, then stops.
    await page.goto("/?default-theme=1");
    await expect(page.locator("style#monochord-theme")).toHaveCount(0);
    await page.goto("/");
    await expect(page.locator("style#monochord-theme")).toHaveCount(0);
    await page.goto("/?default-theme=0");
    await expect(page.locator("style#monochord-theme")).toHaveCount(1);

    await page.goto("/admin/appearance");
    await page.getByRole("button", { name: "Go back to the Monochord theme" }).click();
    await expect(page.getByText("Monochord theme restored")).toBeVisible();
    await page.goto("/");
    await expect(page.locator("style#monochord-theme")).toHaveCount(0);
  });

  test("the simple editor keeps any accent readable", async ({ page }) => {
    await page.goto("/admin/appearance");
    await page.getByRole("tab", { name: "Simple" }).click();
    for (const value of ["#ffff00", "#00ffff", "#111111"]) {
      await page.getByLabel("Main colour", { exact: true }).fill(value);
      await expect(page.getByText("All text stays readable")).toBeVisible();
    }
  });

  test("a shadcn CSS block imports into the editor", async ({ page }) => {
    await page.goto("/admin/appearance");
    await page.getByRole("tab", { name: "Import / export" }).click();
    await page
      .getByLabel("Theme to import")
      .fill(":root { --primary: oklch(0.45 0.2 150); --radius: 0.25rem; }\n.dark { --primary: oklch(0.8 0.15 150); }");
    await page.getByRole("button", { name: "Open in the editor" }).click();
    await expect(page.getByText("Theme opened in the editor")).toBeVisible();
    await expect(page.getByRole("tab", { name: "Advanced" })).toHaveAttribute("aria-selected", "true");
    await expect(page.locator("#token-primary")).toHaveValue("oklch(0.45 0.2 150)");

    await page.getByRole("tab", { name: "Import / export" }).click();
    await page.getByLabel("Theme to import").fill("body { color: red }");
    await page.getByRole("button", { name: "Open in the editor" }).click();
    await expect(page.getByText("No colour variable found")).toBeVisible();
  });

  test("a hard-to-read theme needs an explicit confirmation", async ({ page }) => {
    await page.goto("/admin/appearance");
    await page.getByRole("tab", { name: "Advanced" }).click();
    await page.getByRole("button", { name: "Light", exact: true }).first().click();
    await page.locator("#token-foreground").fill("#f5f5f5");
    await expect(page.getByText(/(pair is|pairs are) hard to read/)).toBeVisible();
    const apply = page.getByRole("button", { name: "Apply to the whole site" });
    await expect(apply).toBeDisabled();
    await page.getByLabel(/Apply anyway/).check();
    await expect(apply).toBeEnabled();
  });

  test("the appearance page fits a phone screen", async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 780 });
    for (const tab of ["Presets", "Simple", "Advanced", "Import / export"]) {
      await page.goto("/admin/appearance");
      await page.getByRole("tab", { name: tab }).click();
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth > window.innerWidth,
      );
      expect(overflow, tab).toBe(false);
    }
  });
});
