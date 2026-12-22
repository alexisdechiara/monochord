import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { signInAsOwner } from "./_owner";

/**
 * A love or a deletion made while ListenBrainz isn't answering is kept
 * and sent later. The stand-in plays the outage, on writes only so the
 * specs running next to this one don't notice.
 */
const STAND_IN = "http://127.0.0.1:4010";

test.skip(
  process.env.E2E_BASE_URL !== undefined || process.env.E2E_LIVE === "1",
  "needs the stand-in ListenBrainz",
);
test.describe.configure({ mode: "serial" });

const mode = (request: APIRequestContext, query: string) => request.get(`${STAND_IN}/__mode?set=${query}`);

test.afterEach(async ({ request }) => {
  await mode(request, "ok");
});

async function pendingOf(page: Page): Promise<{ what: string; track: string }[] | undefined> {
  return (await (await page.request.get("/api/upstream-status")).json()).pending;
}

test("a love made during an outage is kept, shown to the owner only, then sent", async ({
  page,
  context,
  baseURL,
  request,
}) => {
  test.skip(!(await signInAsOwner(context, baseURL!)), "AUTH_SECRET / OWNER_USERNAME not set");
  await page.goto("/listens");
  const heart = page.locator("button[aria-pressed]:visible").first();
  await expect(heart).toBeVisible();
  const label = (await heart.getAttribute("aria-label"))!;
  const before = await heart.getAttribute("aria-pressed");
  const after = before === "true" ? "false" : "true";

  await mode(request, "e500&only=recording-feedback");
  await heart.click();
  const notice = page.getByText("Change kept, it will be sent automatically");
  await expect(notice).toBeVisible();
  await expect(heart).toHaveAttribute("aria-pressed", after);
  expect(await pendingOf(page)).toHaveLength(1);
  // The reload reads it back from the server.
  await page.reload();
  const again = page.locator(`button[aria-label=${JSON.stringify(label)}]:visible`).first();
  await expect(again).toHaveAttribute("aria-pressed", after);
  // A visitor isn't told about it.
  expect((await (await request.get("/api/upstream-status")).json()).pending).toBeUndefined();

  // Still failing: "Send now" keeps it. Clicking the heart again opens the notice.
  await again.click();
  await expect(notice).toBeVisible();
  expect(await pendingOf(page)).toHaveLength(1);
  await page.getByRole("button", { name: "See more" }).last().click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByText("1 change waiting")).toBeVisible();

  await mode(request, "ok");
  await dialog.getByRole("button", { name: "Send now" }).click();
  await expect(dialog.getByText("1 change waiting")).toBeHidden();
  expect(await pendingOf(page)).toEqual([]);
  // Clicked twice: back to where it started.
  await page.reload();
  await expect(again).toHaveAttribute("aria-pressed", before!);
});

test("a deletion made during an outage hides the listen, and cancelling brings it back", async ({
  page,
  context,
  baseURL,
  request,
}) => {
  test.skip(!(await signInAsOwner(context, baseURL!)), "AUTH_SECRET / OWNER_USERNAME not set");
  test.setTimeout(60_000);
  await page.goto("/listens");
  const menus = page.getByRole("button", { name: /^Actions for/ });
  await expect(menus.first()).toBeVisible();
  const rows = await menus.count();

  await mode(request, "e500&only=delete-listen");
  await menus.first().click();
  await page.getByRole("menuitem", { name: "Delete listen" }).click();
  await page.getByRole("alertdialog").or(page.getByRole("dialog")).getByRole("button", { name: "Delete", exact: true }).click();
  // Sent after the 8 s undo window.
  await expect(page.getByText("Change kept, it will be sent automatically")).toBeVisible({ timeout: 20_000 });
  const [kept] = (await pendingOf(page))!;
  expect(kept.what).toBe("delete");
  expect(kept.track).toBeTruthy();

  await page.getByRole("button", { name: "See more" }).last().click();
  await page.getByRole("dialog").getByRole("button", { name: /^Cancel the change to/ }).click();
  await expect.poll(() => pendingOf(page)).toEqual([]);
  await page.reload();
  await expect(menus).toHaveCount(rows);
});
