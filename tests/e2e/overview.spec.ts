import { expect, test } from "@playwright/test";
import { assertCleanRoute, streamed } from "./_helpers";

/**
 * Overview page, visitor journey. A card with nothing to show (empty
 * history on a fresh CI boot, a statistic ListenBrainz hasn't computed)
 * is left out, so this checks the structure of the cards that are
 * there (each one has its heading) rather than a fixed list.
 */
test("overview: every card renders for a visitor, with no write controls", async ({ page }) => {
  await assertCleanRoute(page, "/", { expectedText: /Monochord/i });
  const cards = page.locator("[data-block] > section");
  const count = await cards.count();
  for (let i = 0; i < count; i++) {
    await expect(cards.nth(i).getByRole("heading", { level: 2 })).toBeVisible();
  }
  // No empty-history placeholder card: those cards are left out instead.
  await expect(page.getByText(/this card will fill in/i)).toHaveCount(0);
  // h1 (profile name) comes before every card heading.
  await expect(page.getByRole("heading", { level: 1 })).toHaveCount(1);
  // Visitors never get owner actions.
  await expect(page.getByRole("button", { name: /delete|unlove/i })).toHaveCount(0);
});

/** Blocks shown on the overview, row by row, with the space left at the end of each row. */
const rowGaps = () => {
  const blocks = [...document.querySelectorAll("[data-block]")];
  const edge = blocks[0].parentElement!.getBoundingClientRect().right;
  const rows = new Map<number, { ids: string[]; right: number }>();
  for (const el of blocks) {
    const r = el.getBoundingClientRect();
    if (r.width === 0) continue;
    const row = rows.get(Math.round(r.top)) ?? { ids: [], right: 0 };
    row.ids.push(el.getAttribute("data-block")!);
    row.right = Math.max(row.right, r.right);
    rows.set(Math.round(r.top), row);
  }
  return [...rows.values()].map((r) => ({ ids: r.ids, gap: Math.round(edge - r.right) }));
};

test("overview: a card without data leaves no hole in its row", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await assertCleanRoute(page, "/");
  await streamed(page);
  const rowOf = async (id: string) => (await page.evaluate(rowGaps)).find((r) => r.ids.includes(id))?.ids;
  const genres = page.locator('[data-block="genres"]');
  test.skip((await genres.count()) === 0, "the history is still empty");
  await expect(page.locator('[data-block="genres"] > section')).toBeVisible();
  expect(await rowOf("top-artists")).toEqual(["top-artists", "genres"]);
  // What React leaves when the card renders nothing.
  await genres.evaluate((el) => el.replaceChildren());
  expect(await rowOf("top-artists")).toEqual(["top-artists"]);
  const rows = await page.evaluate(rowGaps);
  expect(rows.filter((r) => Math.abs(r.gap) > 1)).toEqual([]);
});

test("overview: opens on the last listen, then the ones before it", async ({ page }) => {
  await assertCleanRoute(page, "/");
  await streamed(page);
  const hero = page.locator("#now");
  test.skip((await hero.count()) === 0, "the history is still empty");
  const order = await page.locator("[data-block]").evaluateAll((els) => els.map((e) => e.getAttribute("data-block")));
  expect(order.slice(0, 3)).toEqual(["now", "week", "before"]);
  expect(order.indexOf("year")).toBeLessThan(order.indexOf("all-time"));
  // Someone else's year, for a visitor.
  await expect(page.locator("#year").getByRole("heading")).toHaveText("Their year");
  // One listen isn't shown in both blocks: the strip starts with an older one.
  const heroLink = await hero.getByRole("heading").getByRole("link").getAttribute("href");
  expect(heroLink).toMatch(/^\/recording\//);
  await expect(page.locator("#before li")).toHaveCount(8);
  await expect(hero.getByRole("button")).toHaveCount(0);
});

test("overview: a phone gets three listens before the last one", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await assertCleanRoute(page, "/");
  await streamed(page);
  test.skip((await page.locator("#before").count()) === 0, "the history is still empty");
  await expect(page.locator("#before li:visible")).toHaveCount(3);
});

test("the profile header is one line, and its tabs stay in view on a phone", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 700 });
  await assertCleanRoute(page, "/");
  await streamed(page);
  await page.evaluate(() => window.scrollTo(0, 900));
  const tabs = page.getByRole("navigation").filter({ has: page.getByRole("link", { name: "Stats", exact: true }) });
  await expect.poll(async () => Math.round((await tabs.boundingBox())!.y)).toBe(56);
  await page.setViewportSize({ width: 1280, height: 800 });
  const name = (await page.getByRole("heading", { level: 1 }).boundingBox())!;
  const bar = (await tabs.boundingBox())!;
  expect(name.y).toBeGreaterThanOrEqual(bar.y);
  expect(name.y + name.height).toBeLessThanOrEqual(bar.y + bar.height);
});

test("loves: the most loved artists stay in view while scrolling", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 700 });
  await assertCleanRoute(page, "/loves?view=list");
  await streamed(page);
  const card = page.locator("#loved-artists");
  test.skip((await card.count()) === 0, "no loves");
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight / 3));
  await expect.poll(async () => (await card.boundingBox())!.y).toBeGreaterThanOrEqual(56);
});
