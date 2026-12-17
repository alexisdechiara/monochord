import { expect, test } from "@playwright/test";
import { assertCleanRoute } from "./_helpers";

/**
 * Phone pass and the Stats period picker. The history may be empty on a
 * fresh CI boot, so this checks layout and navigation, not numbers.
 */
const PROFILE_ROUTES = ["/", "/listens", "/stats", "/loves", "/relations"];

test.describe("phone width", () => {
  test.use({ viewport: { width: 360, height: 800 } });

  for (const route of PROFILE_ROUTES) {
    test(`${route} never scrolls sideways at 360 px`, async ({ page }) => {
      await assertCleanRoute(page, route);
      const { scroll, client, culprits } = await page.evaluate(() => {
        const client = document.documentElement.clientWidth;
        // The outermost elements that stick out without a clipping parent,
        // so a failure names what to fix.
        const culprits: string[] = [];
        for (const el of document.querySelectorAll<HTMLElement>("body *")) {
          const r = el.getBoundingClientRect();
          if (r.width === 0 || r.right <= client + 1) continue;
          let clipped = false;
          for (let a = el.parentElement; a; a = a.parentElement) {
            if (getComputedStyle(a).overflowX !== "visible") {
              clipped = true;
              break;
            }
          }
          if (clipped) continue;
          const cls = typeof el.className === "string" ? el.className.slice(0, 80) : "";
          culprits.push(`${el.tagName.toLowerCase()} → ${Math.round(r.right)}px .${cls} "${(el.textContent ?? "").trim().slice(0, 40)}"`);
          if (culprits.length >= 5) break;
        }
        return { scroll: document.documentElement.scrollWidth, client, culprits };
      });
      expect(scroll, culprits.join("\n")).toBeLessThanOrEqual(client);
    });
  }

  test("stats: one period button lists every period", async ({ page }) => {
    await assertCleanRoute(page, "/stats");
    const picker = page.getByRole("button", { name: /Period:/ });
    await expect(picker).toBeVisible();
    await picker.click();
    await expect(page.getByRole("menuitemradio", { name: "All time" })).toBeVisible();
  });
});

test("stats: a period link changes the URL and keeps one h1", async ({ page }) => {
  // The client router only updates the URL once the new page's server
  // render arrives; in CI that render waits on live ListenBrainz calls
  // (genres, countries) and can take longer than the default 10 s.
  test.setTimeout(60_000);
  await page.setViewportSize({ width: 1280, height: 900 });
  await assertCleanRoute(page, "/stats");
  await page.getByRole("link", { name: "All time" }).first().click();
  await expect(page).toHaveURL(/period=all_time/, { timeout: 40_000 });
  await expect(page.getByRole("heading", { level: 1 })).toHaveCount(1);
});

test("old ?range= links still work", async ({ page }) => {
  await assertCleanRoute(page, "/stats?range=this_month");
  await expect(page.getByRole("heading", { level: 1 })).toHaveCount(1);
});
