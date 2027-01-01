import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { expect, type Page, test } from "@playwright/test";
import { strFromU8, unzipSync } from "fflate";
import { open, signedIn } from "./helpers";

const sample = (name: string) => fileURLToPath(new URL(`./files/${name}`, import.meta.url));

async function preview(page: Page, path: string, name: string) {
  await page.getByLabel("File", { exact: true }).setInputFiles({
    name,
    mimeType: "application/json",
    buffer: await readFile(path),
  });
  await page.getByRole("button", { name: "Preview import" }).click();
  return page.getByRole("region", { name: `Preview of ${name}` });
}

test("a developer imports files, sees each change before applying it, and exports them unchanged", async ({
  browser,
}, testInfo) => {
  const developer = await signedIn(browser, "dev@acme.test");
  const page = developer.page;
  await open(page, "/p/demo");
  await page.getByRole("link", { name: "Files" }).click();
  await expect(page.getByRole("button", { name: "Preview import" })).toBeDisabled();

  const firstPreview = page.waitForRequest(
    (request) => request.method() === "POST" && (request.postData() ?? "").includes("checkout.pay"),
  );
  const first = await preview(page, sample("en.json"), "en.json");
  const developerRequest = await firstPreview;
  await expect(page.getByLabel("File format").first()).toHaveValue("json-flat");
  await expect(first).toContainText("3 new keys");
  await first.getByText("New keys", { exact: true }).click();
  await expect(first.getByRole("listitem").filter({ hasText: "checkout.pay" })).toBeVisible();
  await first.getByRole("button", { name: "Apply import" }).click();
  await expect(page.getByRole("status")).toContainText("Imported en.json: 3 keys added");

  const again = await preview(page, sample("en.json"), "en.json");
  await expect(again).toContainText("Nothing to import");
  await expect(again.getByRole("button", { name: "Apply import" })).toHaveCount(0);

  await page.getByLabel("Language of this file").selectOption("vi");
  await page.getByLabel("Import as").selectOption("approved");
  const translations = await preview(page, sample("vi.json"), "vi.json");
  await expect(translations).toContainText("3 new translations");
  await expect(translations).toContainText(
    "1 translation fails a check and will be imported as To review",
  );
  await expect(translations).toContainText("1 key is not in this project and will be skipped");
  await translations.getByRole("button", { name: "Apply import" }).click();
  await expect(page.getByRole("status")).toContainText(
    "Imported vi.json: 3 translations added, 0 translations changed, 1 held for review.",
  );

  await page.getByLabel("Language of this file").selectOption("en");
  const edited = await preview(page, sample("expected/en.json"), "en.json");
  await expect(edited).toContainText("1 changed source text");
  await expect(edited).not.toContainText("new key");
  await edited.getByText("Changed source texts", { exact: true }).click();
  await expect(edited.getByRole("group").getByRole("listitem")).toHaveText([
    "checkout.pay: Pay {{amount}} → Pay {{amount}} now",
  ]);
  await page.screenshot({
    path: testInfo.outputPath("files-import-preview.png"),
    fullPage: true,
    animations: "disabled",
  });
  await edited.getByRole("button", { name: "Apply import" }).click();
  await expect(page.getByRole("status")).toContainText(
    "1 source text changed, 0 keys deleted, 1 approved translation sent back to review, 0 tiles filled from memory.",
  );

  await page.getByLabel("Only approved translations").check();
  await page.getByLabel("Is left out of the file").check();
  const downloading = page.waitForEvent("download");
  await page.getByRole("button", { name: "Export", exact: true }).click();
  const download = await downloading;
  expect(download.suggestedFilename()).toBe("demo.zip");
  const archive = unzipSync(new Uint8Array(await readFile(await download.path())));
  expect(Object.keys(archive).sort()).toEqual(["en.json", "vi.json"]);
  for (const name of ["en.json", "vi.json"]) {
    const written = archive[name];
    expect(written && strFromU8(written), name).toBe(
      await readFile(sample(`expected/${name}`), "utf8"),
    );
  }

  const single = await developer.context.request.get("/api/p/demo/export?lang=vi&missing=empty");
  expect(single.headers()["content-disposition"]).toBe('attachment; filename="vi.json"');
  expect(await single.text()).toBe(
    '{\n  "checkout.pay": "Thanh toán {{amount}}",\n  "home.greeting": "Chào buổi sáng",\n  "cart.empty": "Giỏ hàng trống"\n}\n',
  );

  await page.getByRole("link", { name: "Overview" }).click();
  await expect(page.getByRole("listitem").filter({ hasText: "Tiếng Việt" })).toContainText("33%");

  const translator = await signedIn(browser, "linh@acme.test");
  await open(translator.page, "/p/demo");
  await expect(translator.page.getByRole("link", { name: "Files" })).toHaveCount(0);
  await open(translator.page, "/p/demo/files");
  await expect(
    translator.page.getByText("Only an owner or a developer can import and export files."),
  ).toBeVisible();
  const refusedExport = await translator.context.request.get("/api/p/demo/export");
  expect(refusedExport.status()).toBe(403);
  const { cookie: _cookie, "content-length": _length, ...headers } = developerRequest.headers();
  const forged = await translator.context.request.fetch(developerRequest.url(), {
    method: "POST",
    headers,
    data: developerRequest.postData() ?? "",
  });
  expect(forged.status()).toBe(403);

  await translator.context.close();
  await developer.context.close();
});
