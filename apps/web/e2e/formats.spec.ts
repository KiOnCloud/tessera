import { readFile } from "node:fs/promises";
import { type Download, expect, type Page, test } from "@playwright/test";
import { strFromU8, strToU8, unzipSync, zipSync } from "fflate";
import { open, signedIn } from "./helpers";

const resx = (texts: Record<string, string>) => `<?xml version="1.0" encoding="utf-8"?>
<root>
${Object.entries(texts)
  .map(
    ([name, text]) =>
      `  <data name="${name}" xml:space="preserve">\n    <value>${text}</value>\n  </data>`,
  )
  .join("\n")}
</root>
`;

const csv = `key,description,en,vi,fr
Cart_Empty,On the cart page,Your cart is empty,Giỏ hàng trống,Votre panier est vide
Order_Total,,Total: {0},Tổng: {0},Total : {0}
Pay,,Pay now,,Payer
`;

async function createProjectIn(page: Page, name: string, format: string) {
  await open(page, "/projects/new");
  await page.getByLabel("Project name").fill(name);
  await page.getByLabel("Target languages").fill("vi");
  await page.getByLabel("File format").selectOption(format);
  await page.getByRole("button", { name: "Create project" }).click();
  await expect(page.getByRole("heading", { name, level: 1 })).toBeVisible();
}

async function preview(page: Page, name: string, content: string | Uint8Array) {
  await page.getByLabel("File", { exact: true }).setInputFiles({
    name,
    mimeType: "application/octet-stream",
    buffer: Buffer.from(content),
  });
  await page.getByRole("button", { name: "Preview import" }).click();
  return page.getByRole("region", { name: `Preview of ${name}` });
}

const exporting = (page: Page) => page.getByRole("region", { name: "Export" });

async function exported(page: Page, button = "Export"): Promise<Download> {
  const downloading = page.waitForEvent("download");
  await exporting(page).getByRole("button", { name: button, exact: true }).click();
  return downloading;
}

const contentOf = async (download: Download) =>
  new Uint8Array(await readFile(await download.path()));

test("a .NET project brings its .resx files in and gets them back, in any other format too", async ({
  browser,
}, testInfo) => {
  const developer = await signedIn(browser, "dev@acme.test");
  const page = developer.page;
  await createProjectIn(page, "Desk", "resx");
  await open(page, "/p/desk/files");

  const first = await preview(
    page,
    "Strings.resx",
    resx({ Cart_Empty: "Your cart is empty", Order_Total: "Total: {0}" }),
  );
  await expect(page.getByLabel("File format").first()).toHaveValue("resx");
  await expect(first).toContainText("2 new keys");
  await first.getByRole("button", { name: "Apply import" }).click();
  await expect(page.getByRole("status")).toContainText("Imported Strings.resx: 2 keys added");

  await page.getByLabel("Language of this file").selectOption("vi");
  await page.getByLabel("Import as").selectOption("approved");
  const second = await preview(
    page,
    "Strings.vi.resx",
    resx({ Cart_Empty: "Giỏ hàng trống", Order_Total: "Tổng: {1}" }),
  );
  await expect(second).toContainText("2 new translations");
  await expect(second).toContainText(
    "1 translation fails a check and will be imported as To review",
  );
  await second.getByRole("button", { name: "Apply import" }).click();
  await expect(page.getByRole("status")).toContainText("2 translations added");

  const bundle = await exported(page);
  expect(bundle.suggestedFilename()).toBe("desk.zip");
  const files = unzipSync(await contentOf(bundle));
  expect(Object.keys(files).sort()).toEqual(["Strings.resx", "Strings.vi.resx"]);
  expect(strFromU8(files["Strings.vi.resx"] ?? new Uint8Array())).toContain(
    "<value>Giỏ hàng trống</value>",
  );

  await exporting(page).getByLabel("File format").selectOption("android-xml");
  await expect(exporting(page).getByText("Stays in the file with an empty text")).toHaveCount(0);
  await exporting(page).getByLabel("Language").selectOption("vi");
  await exporting(page).getByLabel("Only approved translations").check();
  const single = await exported(page);
  expect(single.suggestedFilename()).toBe("strings.xml");
  const android = strFromU8(await contentOf(single));
  expect(android).toContain('<string name="Cart_Empty">Giỏ hàng trống</string>');
  expect(android).not.toContain("Order_Total");

  await page.screenshot({
    path: testInfo.outputPath("files-every-format.png"),
    fullPage: true,
    animations: "disabled",
  });
  await developer.context.close();
});

test("one table brings every language of the project at once, and a workbook carries them out", async ({
  browser,
}, testInfo) => {
  const developer = await signedIn(browser, "dev@acme.test");
  const page = developer.page;
  await createProjectIn(page, "Sheet", "csv");
  await open(page, "/p/sheet/files");

  const seen = await preview(page, "texts.csv", csv);
  await expect(page.getByLabel("Language of this file")).toHaveValue("every-language");
  await expect(seen.getByRole("region", { name: "Source texts" })).toContainText("3 new keys");
  await expect(seen.getByRole("region", { name: "vi" })).toContainText("2 new translations");
  await expect(seen).toContainText(
    "Not imported, because the project does not have these languages: fr.",
  );
  await page.screenshot({
    path: testInfo.outputPath("files-every-language.png"),
    fullPage: true,
    animations: "disabled",
  });
  await seen.getByRole("button", { name: "Apply import" }).click();
  await expect(page.getByRole("status")).toContainText("Imported texts.csv: 3 keys added");
  await expect(page.getByRole("status")).toContainText("Translations of vi: 2 added");

  const table = await exported(page);
  expect(table.suggestedFilename()).toBe("translations.csv");
  expect(strFromU8(await contentOf(table))).toContain("Giỏ hàng trống");

  await exporting(page).getByLabel("File format").selectOption("xlsx");
  const workbook = await exported(page);
  expect(workbook.suggestedFilename()).toBe("translations.xlsx");
  const bytes = await contentOf(workbook);
  expect(Object.keys(unzipSync(bytes))).toContain("xl/workbook.xml");
  const back = await preview(page, "translations.xlsx", bytes);
  await expect(page.getByLabel("File format").first()).toHaveValue("xlsx");
  await expect(back.getByRole("region", { name: "vi" })).toContainText("Nothing to import");
  await expect(back.getByRole("region", { name: "Source texts" })).toContainText(
    "Nothing to import",
  );
  await developer.context.close();
});

test("what a format cannot hold is shown before the export, and a file that is no workbook is refused", async ({
  browser,
}) => {
  const developer = await signedIn(browser, "dev@acme.test");
  const page = developer.page;
  await createProjectIn(page, "Loose", "json-flat");
  await open(page, "/p/loose/files");
  const json = await preview(page, "en.json", '{"ok": "Fine", "not a name!": "Hello"}');
  await json.getByRole("button", { name: "Apply import" }).click();
  await expect(page.getByRole("status")).toContainText("2 keys added");

  await exporting(page).getByLabel("File format").selectOption("android-xml");
  await exporting(page).getByLabel("Language").selectOption("en");
  await exporting(page).getByRole("button", { name: "Export", exact: true }).click();
  await expect(exporting(page)).toContainText("1 text does not fit this format as it is");
  await expect(exporting(page).getByRole("listitem")).toContainText("not a name! (en)");
  const anyway = await exported(page, "Export anyway");
  expect(strFromU8(await contentOf(anyway))).toContain('<string name="ok">Fine</string>');

  await page.getByLabel("File", { exact: true }).setInputFiles({
    name: "broken.xlsx",
    mimeType: "application/octet-stream",
    buffer: Buffer.from(zipSync({ "note.txt": strToU8("no workbook") })),
  });
  await page.getByLabel("File format").first().selectOption("xlsx");
  await page.getByRole("button", { name: "Preview import" }).click();
  await expect(page.getByRole("alert").first()).toContainText("broken.xlsx cannot be read.");
  await developer.context.close();
});
