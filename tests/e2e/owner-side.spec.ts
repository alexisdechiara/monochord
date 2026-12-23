import { expect, test, type Page } from "@playwright/test";
import { STABLE_MBIDS, streamed } from "./_helpers";
import { signInAsOwner } from "./_owner";

/**
 * "You and …" on the album and track pages, and the two voices: the
 * owner reads "you", a visitor reads about them. The stand-in's history
 * holds the album heard start to finish three times.
 */
const OWNER = process.env.OWNER_USERNAME ?? "";
const ALBUM = `/release-group/${STABLE_MBIDS.releaseGroup}`;
const TRACK = `/recording/${STABLE_MBIDS.recording}`;

/** The history syncs in the background: reload until the page has it. */
async function openWithHistory(page: Page, path: string, title: string) {
  await expect(async () => {
    await page.goto(path);
    await expect(page.getByRole("heading", { name: title, exact: true })).toBeVisible({ timeout: 5_000 });
    await expect(page.getByText(/listens?, from the full history/)).toBeVisible({ timeout: 1_000 });
  }).toPass({ timeout: 25_000 });
  await streamed(page);
}

test("the album page shows what a visitor needs to know of the owner's listening", async ({ page }) => {
  test.skip(!OWNER || process.env.E2E_LIVE === "1", "needs the stand-in and OWNER_USERNAME");
  await openWithHistory(page, ALBUM, `${OWNER} and Please Please Me`);
  const card = page.getByRole("region", { name: `${OWNER} and Please Please Me` });
  await expect(card).toContainText("3 times");
  await expect(card).toContainText("I Saw Her Standing There");
  await expect(card).not.toContainText(/\byour?\b/i);
  await expect(page.getByText(/Their listens of each track/)).toBeVisible();
  await expect(page.getByRole("link", { name: "Hey Jude" })).toBeVisible();
});

test("the track page tells what comes next", async ({ page }) => {
  test.skip(!OWNER || process.env.E2E_LIVE === "1", "needs the stand-in and OWNER_USERNAME");
  await openWithHistory(page, TRACK, `${OWNER} and this track`);
  const next = page.getByRole("region", { name: "What comes next" });
  await expect(next.getByRole("listitem")).toHaveCount(1);
  await expect(next).toContainText("Misery");
  await expect(next).toContainText("3 times");
  await expect(page.getByRole("region", { name: "Their latest listens" }).getByRole("listitem")).toHaveCount(3);
});

test("the owner is spoken to, a visitor is told about them", async ({ page, context, baseURL }) => {
  test.skip(process.env.E2E_LIVE === "1", "needs the stand-in");
  await page.goto("/stats");
  await expect(page.getByRole("heading", { name: "Their genres" })).toBeVisible();
  test.skip(!(await signInAsOwner(context, baseURL!)), "needs AUTH_SECRET and OWNER_USERNAME");
  await page.goto("/stats");
  await expect(page.getByRole("heading", { name: "Your genres" })).toBeVisible();
});

test("the owner loves, edits and deletes from the overview, and unloves from the covers", async ({ page, context, baseURL }) => {
  test.skip(process.env.E2E_BASE_URL !== undefined || process.env.E2E_LIVE === "1", "needs the stand-in");
  test.skip(!(await signInAsOwner(context, baseURL!)), "needs AUTH_SECRET and OWNER_USERNAME");
  await page.goto("/");
  await streamed(page);
  const row = page.locator("#recent li").first();
  await expect(row.getByRole("button", { name: /^Love/ })).toBeVisible();
  await row.getByRole("button", { name: /^Actions/ }).click();
  await expect(page.getByRole("menuitem", { name: /delete/i })).toBeVisible();
  await page.getByRole("menuitem", { name: /edit/i }).click();
  await expect(page.locator("#recent").getByRole("group").getByRole("textbox")).toHaveCount(3);
  await expect(page.locator("#loves li").first().getByRole("button", { name: /^Love/ })).toHaveAttribute("aria-pressed", "true");

  // One ListenBrainz knows by its own id only: still loved, and can be taken back.
  const second = page.locator("#loves li").nth(1);
  const [track, artist] = (await second.innerText()).split("\n").filter(Boolean);
  const unlinked = page
    .locator("#loves li")
    .filter({ hasText: track })
    .filter({ hasText: artist })
    .getByRole("button", { name: /^Love/ });
  await expect(unlinked).toHaveAttribute("aria-pressed", "true");
  await unlinked.click();
  await expect(unlinked).toHaveCount(0);
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(unlinked).toHaveAttribute("aria-pressed", "true");

  await page.goto("/loves");
  await streamed(page);
  const year = page.getByRole("region", { name: /^\d{4}$/ }).first();
  await expect(year.getByRole("listitem").first().getByRole("button", { name: /^Love/ })).toHaveAttribute("aria-pressed", "true");
});
