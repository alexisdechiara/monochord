import { expect, test } from "@playwright/test";
import { assertCleanRoute } from "./_helpers";

/**
 * Profile pages + login. The profile pages read the owner's
 * ListenBrainz data; the expected text is site chrome that renders even
 * when ListenBrainz is slow, so the smoke checks the route, not the data.
 */
const STATIC_PAGES: Array<{
  path: string;
  expectedText: string | RegExp;
}> = [
  { path: "/", expectedText: /Monochord/i },
  { path: "/listens", expectedText: /Monochord/i },
  { path: "/stats", expectedText: /Monochord/i },
  { path: "/loves", expectedText: /Monochord/i },
  { path: "/relations", expectedText: /Monochord/i },
  { path: "/login", expectedText: /Sign in/i },
];

for (const spec of STATIC_PAGES) {
  test(`static: ${spec.path} renders cleanly`, async ({ page }) => {
    await assertCleanRoute(page, spec.path, {
      expectedText: spec.expectedText,
    });
  });
}

test("static: 404 page surfaces a 404 status", async ({ page }) => {
  // Not-found is not a regression — it's the route doing its job.
  // assertCleanRoute(...) takes the expected status as 404 here.
  await assertCleanRoute(page, "/this-route-does-not-exist", {
    expectedStatus: 404,
    expectedText: /The string snapped/,
  });
  // The header comes along, and its search opens from the page.
  await page.getByRole("button", { name: "Search", exact: true }).click();
  await expect(page.getByRole("combobox")).toBeFocused();
});

test("static: an id that isn't one gets the same 404 page", async ({ page }) => {
  await assertCleanRoute(page, "/artist/foo", { expectedStatus: 404, expectedText: /The string snapped/ });
});

test("static: legacy /user/<name> URLs redirect home", async ({ page }) => {
  await page.goto("/user/someone/stats");
  await expect(page).toHaveURL(/\/$/);
});

test.describe("i18n", () => {
  test.use({ locale: "fr-FR", extraHTTPHeaders: { "Accept-Language": "fr-FR,fr;q=0.9" } });

  test("a French browser gets the French interface", async ({ page }) => {
    await assertCleanRoute(page, "/login", { expectedText: /Se connecter/ });
    await expect(page.locator("html")).toHaveAttribute("lang", "fr");
  });
});
