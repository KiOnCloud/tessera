import { expect, test } from "@playwright/test";
import { createProject, importStrings, open, signedIn } from "./helpers";

test("a project holds several files, filters by one, and moves keys between them", async ({
  browser,
}, testInfo) => {
  test.setTimeout(120_000);
  const { page, context } = await signedIn(browser, "dev@acme.test", {
    viewport: { width: 1440, height: 900 },
  });
  await createProject(page, "Several files", "vi");
  await importStrings(page, "several-files", { title: "Web title", "web.only": "Only web" });
  await importStrings(
    page,
    "several-files",
    { title: "Mobile title" },
    { lang: "en", namespace: "mobile" },
  );

  await open(page, "/p/several-files/strings");
  const filter = page.getByLabel("Filter by namespace");
  await filter.selectOption("mobile");
  await expect(page.getByText("Mobile title")).toBeVisible();
  await expect(page.getByText("Web title")).toHaveCount(0);
  await expect(page.getByText("Namespace mobile")).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath("namespace-filter.png") });

  await filter.selectOption("");
  await page.getByLabel("Select web.only").check();
  await page.getByRole("button", { name: "Move…" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Namespace").fill("mobile");
  await dialog.getByRole("button", { name: "Move", exact: true }).click();
  await expect(page.getByText("1 key moved to another namespace.")).toBeVisible();
  await filter.selectOption("mobile");
  await expect(page.getByText("Only web")).toBeVisible();
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(page.getByText("Only web")).toHaveCount(0);

  await page.getByRole("button", { name: "New key" }).click();
  await dialog.getByLabel("Key name").fill("web.only");
  await dialog.getByLabel("Source text").fill("Only mobile");
  await expect(dialog.getByLabel("Namespace")).toHaveValue("mobile");
  await dialog.getByRole("button", { name: "Add key" }).click();
  await expect(page.getByText("Only mobile")).toBeVisible();

  await open(page, "/p/several-files/files");
  const zip = page.waitForEvent("download");
  await page.getByRole("button", { name: "Export", exact: true }).click();
  expect((await zip).suggestedFilename()).toBe("several-files.zip");
  await page.locator("form[action$=export]").getByLabel("Namespace").selectOption("mobile");
  await page.locator("form[action$=export]").getByLabel("Language").selectOption("en");
  const one = page.waitForEvent("download");
  await page.getByRole("button", { name: "Export", exact: true }).click();
  const stream = await (await one).createReadStream();
  const chunks: Buffer[] = [];
  for await (const chunk of stream) chunks.push(Buffer.from(chunk));
  expect(JSON.parse(Buffer.concat(chunks).toString())).toEqual({
    title: "Mobile title",
    "web.only": "Only mobile",
  });
  await context.close();
});
