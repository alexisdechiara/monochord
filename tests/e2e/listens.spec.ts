import { expect, test } from "@playwright/test";

/** Dated by the stand-in's own album session, 80 days ago. */
const MONTH = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Paris", year: "numeric", month: "2-digit" })
  .format(new Date(Date.now() - 80 * 86_400_000))
  .slice(0, 7);

test.describe("listening journal", () => {
  test.skip(
    process.env.E2E_BASE_URL !== undefined || process.env.E2E_LIVE === "1",
    "needs the stand-in's listens",
  );

  test("a month shows its sessions, with the album folded into one line", async ({ page }) => {
    await expect(async () => {
      await page.goto(`/listens?month=${MONTH}`);
      await expect(page.getByRole("navigation", { name: "Go to a month" })).toBeVisible({ timeout: 1_000 });
    }).toPass({ timeout: 20_000 });
    const session = page.locator("section", { has: page.getByRole("heading", { level: 4 }) }).last();
    await expect(session.getByRole("listitem")).toHaveCount(0);
    await session.getByRole("button", { name: /^\d+ tracks$/ }).click();
    expect(await session.getByRole("listitem").count()).toBeGreaterThanOrEqual(4);
    await session.getByRole("button", { name: "Show less" }).click();
    await expect(session.getByRole("listitem")).toHaveCount(0);

    await page.getByRole("link", { name: "Show all listens" }).click();
    await expect(page).toHaveURL(/\/listens$/);
  });

  test("the plain list stays one click away, and a search is always one", async ({ page }) => {
    await page.goto("/listens");
    await page.getByRole("tab", { name: "List" }).click();
    await expect(page).toHaveURL(/view=list/);
    await expect(page.getByRole("heading", { level: 4 })).toHaveCount(0);

    await page.getByRole("searchbox", { name: /title, artist or album/i }).fill("please");
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(/q=please/);
    await expect(page.getByRole("tab", { name: "List" })).toHaveCount(0);
  });
});
