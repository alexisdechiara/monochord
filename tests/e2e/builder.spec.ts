import { expect, test } from "@playwright/test";
import sharp from "sharp";

import { streamed } from "./_helpers";
import { signInAsOwner } from "./_owner";

/**
 * Free builder: the owner's own notes and pictures on the overview,
 * the AVIF / WebP conversion of uploads, and earlier versions.
 */
test.describe.configure({ mode: "serial" });

async function reset(page: import("@playwright/test").Page) {
  await page.goto("/admin/layout");
  const button = page.getByRole("button", { name: "Go back to the default layout" });
  if (await button.isVisible()) {
    await button.click();
    await expect(page.getByText("Default layout restored")).toBeVisible();
  }
}

test.describe("layout builder", () => {
  test.beforeEach(async ({ context, baseURL }) => {
    const ok = await signInAsOwner(context, baseURL!);
    test.skip(!ok, "AUTH_SECRET and OWNER_USERNAME are needed to sign in as the owner");
  });

  test.afterAll(async ({ browser, baseURL }) => {
    const context = await browser.newContext();
    if (await signInAsOwner(context, baseURL!)) await reset(await context.newPage());
    await context.close();
  });

  test("a note shows on the overview as plain text", async ({ page }) => {
    await reset(page);
    await page.getByRole("button", { name: "Note", exact: true }).click();
    await page.getByLabel("Title", { exact: true }).fill("Ce mois-ci");
    await page.getByLabel("Text", { exact: true }).fill("Beaucoup de <b>Pomme</b>.\n\nEt du jazz.");
    await page.getByRole("button", { name: "Done" }).click();
    await page.getByRole("button", { name: "Half" }).click();
    await page.getByRole("button", { name: "Save", exact: true }).click();
    await expect(page.getByText("Layout saved")).toBeVisible();

    await page.goto("/");
    await streamed(page);
    const note = page.locator("[data-block^='text-']");
    await expect(note.getByRole("heading", { name: "Ce mois-ci" })).toBeVisible();
    await expect(note.getByText("Beaucoup de <b>Pomme</b>.")).toBeVisible();
    await expect(note.locator("p")).toHaveCount(2);
    await expect(note.locator("b")).toHaveCount(0);
    expect(await note.getAttribute("class")).toContain("lg:grow-3");
  });

  test("an uploaded picture is served as AVIF or WebP", async ({ page, request }) => {
    await page.goto("/admin/layout");
    await page.getByRole("button", { name: "Picture", exact: true }).click();
    const png = await sharp({
      create: { width: 2400, height: 1200, channels: 3, background: { r: 200, g: 80, b: 40 } },
    })
      .png()
      .toBuffer();
    await page.locator("input[type=file]").setInputFiles({ name: "photo.png", mimeType: "image/png", buffer: png });
    await expect(page.getByText("Replace the picture")).toBeVisible({ timeout: 20_000 });
    await page.getByLabel("Description for screen readers").fill("Un vinyle orange");
    await page.getByLabel("Caption").fill("Mon disque du moment");
    await page.getByRole("button", { name: "Done" }).click();
    await page.getByRole("button", { name: "Save", exact: true }).click();
    await expect(page.getByText("Layout saved")).toBeVisible();

    await page.goto("/");
    await streamed(page);
    const img = page.locator("[data-block^='image-'] img");
    await expect(img).toHaveAttribute("alt", "Un vinyle orange");
    await expect(page.getByText("Mon disque du moment")).toBeVisible();
    const src = (await img.getAttribute("src"))!;
    expect(src).toMatch(/^\/media\/[a-z0-9]+$/);
    await expect.poll(() => img.evaluate((el: HTMLImageElement) => el.naturalWidth)).toBe(1600);

    const avif = await request.get(src, { headers: { accept: "image/avif,image/webp,*/*" } });
    expect(avif.headers()["content-type"]).toBe("image/avif");
    const webp = await request.get(src, { headers: { accept: "image/webp,*/*" } });
    expect(webp.headers()["content-type"]).toBe("image/webp");
    expect((await avif.body()).byteLength).toBeLessThan(png.byteLength);
  });

  test("a non-picture is refused with a message", async ({ page }) => {
    await page.goto("/admin/layout");
    await page.getByRole("button", { name: "Picture", exact: true }).click();
    await page
      .locator("input[type=file]")
      .setInputFiles({ name: "notes.png", mimeType: "image/png", buffer: Buffer.from("not an image") });
    await expect(page.getByText("This file isn't a picture")).toBeVisible();
  });

  test("an earlier version can be loaded and saved back", async ({ page }) => {
    await page.goto("/admin/layout");
    await page.getByRole("button", { name: "Versions" }).click();
    const versions = page.getByRole("dialog", { name: "Earlier versions" });
    await expect(versions.getByRole("listitem").first()).toBeVisible();
    // The newest version is the layout before the picture was added: one note, no picture.
    await versions.getByRole("button", { name: "Load" }).first().click();
    await expect(page.getByText("Version loaded in the editor")).toBeVisible();
    await expect(page.locator("[data-layout-block^='image-']")).toHaveCount(0);
    await page.getByRole("button", { name: "Save", exact: true }).click();
    await expect(page.getByText("Layout saved")).toBeVisible();
    await page.goto("/");
    await streamed(page);
    await expect(page.locator("[data-block^='image-']")).toHaveCount(0);
    await expect(page.locator("[data-block^='text-']")).toHaveCount(1);
  });

  test("the editor fits a phone", async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 800 });
    await page.goto("/admin/layout");
    await page.getByRole("button", { name: "Picture", exact: true }).click();
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow).toBeLessThanOrEqual(0);
  });
});

test("visitors can't upload", async ({ request }) => {
  const res = await request.post("/admin/media", { multipart: { file: { name: "x.png", mimeType: "image/png", buffer: Buffer.from("x") } } });
  expect(res.status()).toBe(403);
});
