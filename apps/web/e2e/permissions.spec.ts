import { expect, test } from "@playwright/test";
import { createProject, importStrings, open, password, signedIn } from "./helpers";

test.describe.configure({ mode: "serial" });

test("a person invited to one project translates there and sees nothing else", async ({
  browser,
}, testInfo) => {
  const { context, page } = await signedIn(browser, "owner@acme.test");
  await createProject(page, "Brochure", "vi, ja");
  await importStrings(page, "brochure", { headline: "Fresh every morning" });
  await createProject(page, "Payroll", "vi");

  await page.getByRole("link", { name: "Team", exact: true }).click();
  await page.getByRole("button", { name: "Invite member" }).click();
  const dialog = page.getByRole("dialog", { name: "Invite a member" });
  await dialog.getByLabel("Email").fill("mai@vendor.test");
  await dialog.getByLabel("Only chosen projects").check();
  await dialog.getByLabel("Brochure", { exact: true }).selectOption("translate");
  await dialog.getByLabel("Languages for Brochure").fill("vi");
  await page.screenshot({ path: testInfo.outputPath("invite-to-project.png") });
  await dialog.getByRole("button", { name: "Create invitation" }).click();
  const link = (await page.getByLabel("Invite link").textContent()) ?? "";
  await page.getByRole("button", { name: "Done" }).click();
  await expect(page.getByRole("row", { name: /mai@vendor\.test/ })).toContainText("1 project only");

  const theirs = await browser.newContext();
  const mai = await theirs.newPage();
  await open(mai, new URL(link).pathname);
  await mai.getByLabel("Name").fill("Mai Vendor");
  await mai.getByLabel("Password").fill(password);
  await mai.getByRole("button", { name: "Create account and join" }).click();
  await expect(mai.getByRole("link", { name: /Brochure/ }).first()).toBeVisible();
  await expect(mai.getByText("Payroll")).toHaveCount(0);

  await open(mai, "/p/payroll/strings");
  await expect(mai.getByRole("heading", { name: "Project unavailable" })).toBeVisible();
  const download = await mai.request.get("/api/p/payroll/export");
  expect(download.status()).toBe(404);

  await open(mai, "/p/brochure/strings");
  await expect(mai.getByRole("button", { name: "New key" })).toHaveCount(0);
  await expect(mai.getByRole("link", { name: "Files" })).toHaveCount(0);
  await mai.getByRole("button", { name: /^headline, Tiếng Việt/ }).click();
  const editor = mai.getByRole("complementary", { name: "Translation editor" });
  await editor.getByLabel("Translation", { exact: true }).fill("Tươi mỗi sáng");
  await expect(editor.getByText("A reviewer approves it.")).toBeVisible();
  await expect(editor.getByRole("button", { name: /^Approve/ })).toHaveCount(0);
  await editor.getByRole("button", { name: "Save draft" }).click();
  await expect(editor.getByText(/To review|review/i).first()).toBeVisible();
  await mai.screenshot({ path: testInfo.outputPath("translate-only.png"), fullPage: true });
  expect((await mai.request.get("/api/p/brochure/export")).status()).toBe(403);

  await page.getByRole("button", { name: /Invite member/ }).waitFor();
  await page.reload({ waitUntil: "networkidle" });
  await page.getByRole("button", { name: "Edit Mai Vendor" }).click();
  const edit = page.getByRole("dialog", { name: "Edit Mai Vendor" });
  await expect(edit.getByLabel("Brochure", { exact: true })).toHaveValue("translate");
  await edit.getByLabel("Brochure", { exact: true }).selectOption("none");
  await edit.getByRole("button", { name: "Save" }).click();
  await expect(edit).toHaveCount(0);
  await open(mai, "/p/brochure/strings");
  await expect(mai.getByRole("heading", { name: "Project unavailable" })).toBeVisible();

  await theirs.close();
  await context.close();
});

test("an API key does only what was chosen for it", async ({ browser }) => {
  const { context, page } = await signedIn(browser, "owner@acme.test");
  await open(page, "/p/brochure/settings");
  await page.getByLabel("Key name").fill("Vendor sync");
  await page.getByLabel(/^Write:/).uncheck();
  await page.getByLabel(/^Translate:/).check();
  await page.getByRole("button", { name: "Create key" }).click();
  const secret = (await page.getByTestId("new-api-key").textContent()) ?? "";
  await expect(page.getByRole("row", { name: /Vendor sync/ })).toContainText("read, translate");

  const push = (body: Record<string, unknown>) =>
    context.request.post("/api/v1/projects/brochure/import", {
      headers: { authorization: `Bearer ${secret.trim()}` },
      data: body,
    });
  const source = await push({
    kind: "source",
    filename: "en.json",
    text: '{ "headline": "Changed" }',
  });
  expect(source.status()).toBe(403);
  expect((await source.json()).error).toContain("takes the scope write");
  const translation = await push({
    kind: "translation",
    filename: "ja.json",
    text: '{ "headline": "毎朝焼きたて" }',
    lang: "ja",
    status: "review",
  });
  expect(translation.status()).toBe(200);
  await context.close();
});
