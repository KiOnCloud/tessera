import { writeFile } from "node:fs/promises";
import { expect, type Page, test } from "@playwright/test";
import type { LiveIndex } from "@tessera/core/api";
import {
  addPublication,
  createProject,
  importStrings,
  open,
  publicationOf,
  signedIn,
} from "./helpers";

const LONG_SCENARIO_MS = 240_000;
const SOON_MS = 60_000;
const WITHIN_A_MINUTE = { timeout: SOON_MS, intervals: [250] };
const editor = (page: Page) => page.getByRole("complementary", { name: "Translation editor" });

test("an approved text reaches the public address by itself, a source change does not take it away, and an earlier version can come back", async ({
  browser,
}, testInfo) => {
  test.setTimeout(LONG_SCENARIO_MS);
  const { context, page } = await signedIn(browser, "owner@acme.test");
  await createProject(page, "Booth", "vi");
  await importStrings(page, "booth", { "pay.title": "Pay", "pay.cancel": "Cancel" });
  await importStrings(
    page,
    "booth",
    { "pay.title": "Trả tiền" },
    { lang: "vi", status: "approved" },
  );
  const address = await addPublication(page, "booth", "Web app");
  const web = publicationOf(page, "Web app");
  const read = async (file: string) => {
    const answer = await fetch(`${address}/${file}`, { cache: "no-store" });
    return answer.ok ? ((await answer.json()) as unknown) : answer.status;
  };
  const english = { "pay.cancel": "Cancel", "pay.title": "Pay" };

  await expect(web).toContainText("Version 1 since");
  await expect(web).toContainText("Everything is published.");
  await expect.poll(() => read("vi.json")).toEqual({ "pay.title": "Trả tiền" });
  expect(await read("en.json")).toEqual(english);
  const index = (await read("index.json")) as LiveIndex;
  expect(index).toMatchObject({ version: 1, sourceLanguage: "en", languages: ["en", "vi"] });
  await page.screenshot({ path: testInfo.outputPath("published.png"), animations: "disabled" });

  const elsewhere = await browser.newContext({ permissions: ["local-network-access"] });
  const shop = await elsewhere.newPage();
  await shop.route("https://shop.example/", (route) =>
    route.fulfill({ contentType: "text/html", body: "<h1>Shop</h1>" }),
  );
  await shop.goto("https://shop.example/");
  const inShop = await shop.evaluate(
    async (url) => (await fetch(url)).json(),
    `${address}/vi.json`,
  );
  expect(inShop).toEqual({ "pay.title": "Trả tiền" });
  await elsewhere.close();

  await open(page, "/p/booth/strings");
  await page.getByRole("button", { name: /^pay\.cancel, Tiếng Việt/ }).click();
  await editor(page).getByLabel("Translation", { exact: true }).fill("Hủy");
  await editor(page)
    .getByRole("button", { name: /^Approve/ })
    .click();
  await expect(page.getByRole("button", { name: /^pay\.cancel, Tiếng Việt, .*Hủy/ })).toBeVisible();
  const approvedAt = Date.now();
  await expect
    .poll(() => read("vi.json"), WITHIN_A_MINUTE)
    .toEqual({ "pay.cancel": "Hủy", "pay.title": "Trả tiền" });
  const seconds = ((Date.now() - approvedAt) / 1000).toFixed(1);
  testInfo.annotations.push({ type: "seconds from approve to the new file", description: seconds });
  await writeFile(testInfo.outputPath("seconds-to-publish.txt"), seconds);

  await importStrings(page, "booth", { "pay.title": "Pay now", "pay.cancel": "Cancel" });
  await expect
    .poll(() => read("en.json"), WITHIN_A_MINUTE)
    .toEqual({ "pay.cancel": "Cancel", "pay.title": "Pay now" });
  expect(await read("vi.json")).toEqual({ "pay.cancel": "Hủy", "pay.title": "Trả tiền" });

  await open(page, "/p/booth/publishing");
  await web.getByRole("button", { name: "Versions" }).click();
  await expect(web.getByRole("listitem", { name: "Version 3" })).toContainText("Live");
  await web
    .getByRole("listitem", { name: "Version 1" })
    .getByRole("button", { name: "Go back to this" })
    .click();
  await expect(web).toContainText("Version 1 was brought back.");
  await page.screenshot({ path: testInfo.outputPath("went-back.png"), fullPage: true });
  await expect.poll(() => read("en.json"), WITHIN_A_MINUTE).toEqual(english);
  await web.getByRole("button", { name: "Publish now" }).click();
  await expect(web).toContainText("Version 3 since");
  await expect
    .poll(() => read("en.json"), WITHIN_A_MINUTE)
    .toMatchObject({ "pay.title": "Pay now" });

  await web.getByRole("button", { name: "Edit" }).click();
  await web.getByLabel("Every language of the project").uncheck();
  await web.getByLabel("en", { exact: true }).uncheck();
  await page.screenshot({ path: testInfo.outputPath("edit.png"), fullPage: true });
  await web.getByRole("button", { name: "Save" }).click();
  await expect.poll(() => read("en.json"), WITHIN_A_MINUTE).toBe(404);

  await web.getByRole("button", { name: "New address" }).click();
  await web.getByRole("button", { name: "Change the address" }).click();
  await expect(web.locator("code").first()).not.toHaveText(address);
  await expect.poll(() => read("vi.json"), WITHIN_A_MINUTE).toBe(404);
  const moved = await web.locator("code").first().innerText();
  await web.getByRole("button", { name: "Delete", exact: true }).click();
  await web.getByRole("button", { name: "Delete for good" }).click();
  await expect(page.getByText("Nothing is published yet.")).toBeVisible();
  await expect
    .poll(
      async () => (await fetch(`${moved}/vi.json`, { cache: "no-store" })).status,
      WITHIN_A_MINUTE,
    )
    .toBe(404);
  await context.close();

  const translator = await signedIn(browser, "linh@acme.test");
  await open(translator.page, "/p/booth/strings");
  await expect(translator.page.getByRole("link", { name: "Strings" })).toBeVisible();
  await expect(translator.page.getByRole("link", { name: "Publishing" })).toHaveCount(0);
  await open(translator.page, "/p/booth/publishing");
  await expect(translator.page.getByText("Only people who can edit the project")).toBeVisible();
  await translator.context.close();
});
