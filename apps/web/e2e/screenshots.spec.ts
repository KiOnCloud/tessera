import { expect, type Page, test } from "@playwright/test";
import { createProject, importStrings, open, signedIn } from "./helpers";

const editor = (page: Page) => page.getByRole("complementary", { name: "Translation editor" });
const screens = (page: Page) => editor(page).getByRole("region", { name: "Screenshots" });
const openTile = async (page: Page) => {
  await open(page, "/p/kiosk/strings");
  await page.getByRole("button", { name: /^pay\.title, Tiếng Việt/ }).click();
};
const isDrawn = (page: Page, name: string) =>
  screens(page)
    .getByRole("img", { name })
    .evaluate((image: HTMLImageElement) => image.complete && image.naturalWidth);

test("a developer shows where a text appears, a translator sees it, and nobody else does", async ({
  browser,
}, testInfo) => {
  const { context, page } = await signedIn(browser, "dev@acme.test");
  await createProject(page, "Kiosk", "vi");
  await importStrings(page, "kiosk", { "pay.title": "Pay" });
  const picture = await page.screenshot();

  await openTile(page);
  await expect(screens(page)).toContainText("Show translators where this text appears");
  const input = screens(page).getByLabel("Add screenshot");
  await input.setInputFiles({
    name: "fake.png",
    mimeType: "image/png",
    buffer: Buffer.from("<script>alert(1)</script>"),
  });
  await expect(screens(page).getByRole("alert")).toHaveText(
    "This is not a PNG, JPEG, WebP or GIF picture.",
  );
  await input.setInputFiles([
    { name: "pay.png", mimeType: "image/png", buffer: picture },
    { name: "receipt.png", mimeType: "image/png", buffer: picture },
  ]);
  await expect(screens(page).getByRole("listitem")).toHaveCount(2);
  await expect.poll(() => isDrawn(page, "Screenshot pay.png")).toBe(1280);
  await page.screenshot({ path: testInfo.outputPath("screenshots.png"), animations: "disabled" });

  const address = (await screens(page).getByRole("link").first().getAttribute("href")) ?? "";
  const served = await page.request.get(address);
  expect(served.headers()).toMatchObject({
    "content-type": "image/png",
    "x-content-type-options": "nosniff",
    "content-security-policy": "default-src 'none'; sandbox",
  });
  expect((await served.body()).equals(picture)).toBe(true);

  const translator = await signedIn(browser, "linh@acme.test");
  await openTile(translator.page);
  await expect.poll(() => isDrawn(translator.page, "Screenshot receipt.png")).toBe(1280);
  await expect(screens(translator.page).getByText("Add screenshot")).toHaveCount(0);
  await expect(screens(translator.page).getByRole("button")).toHaveCount(0);
  const sent = await translator.page.request.post(
    `${address.slice(0, address.indexOf("/screenshots"))}/keys/any/screenshots`,
    { headers: { "content-type": "image/png" }, data: picture },
  );
  expect(sent.status()).toBe(403);
  await open(translator.page, "/workspaces/new");
  await translator.page.getByLabel("Workspace name").fill("Elsewhere");
  await translator.page.getByRole("button", { name: "Create workspace" }).click();
  await expect(translator.page.getByRole("heading", { name: "Elsewhere" })).toBeVisible();
  expect((await translator.page.request.get(address)).status()).toBe(404);
  await open(translator.page, "/team");
  await translator.page.getByRole("button", { name: "Delete workspace…" }).click();
  const confirm = translator.page.getByRole("dialog");
  await confirm.getByLabel("Workspace name").fill("Elsewhere");
  await confirm.getByRole("button", { name: "Delete workspace" }).click();
  await expect(translator.page.getByRole("heading", { name: "Elsewhere" })).toHaveCount(0);
  await translator.context.close();

  const stranger = await browser.newContext();
  expect((await stranger.request.get(new URL(address, page.url()).href)).status()).toBe(401);
  await stranger.close();

  const receipt = screens(page)
    .getByRole("listitem")
    .filter({
      has: page.getByRole("img", { name: "Screenshot receipt.png" }),
    });
  await receipt.getByRole("button", { name: "Delete screenshot receipt.png" }).click();
  await receipt.getByRole("button", { name: "Cancel" }).click();
  await receipt.getByRole("button", { name: "Delete screenshot receipt.png" }).click();
  await receipt.getByRole("button", { name: "Delete for good" }).click();
  await expect(screens(page).getByRole("listitem")).toHaveCount(1);
  await openTile(page);
  await expect(screens(page).getByRole("listitem")).toHaveCount(1);
  await context.close();
});
