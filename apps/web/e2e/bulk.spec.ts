import { expect, type Locator, type Page, test } from "@playwright/test";
import { createProject, importStrings, open, signedIn } from "./helpers";

const DESKTOP = { width: 1440, height: 900 };
const PHONE = { width: 390, height: 844 };
const LONG_SCENARIO_MS = 120_000;
const KEYS = 120;
const BROKEN = ["line.007", "line.063", "line.119"];

const names = Array.from(
  { length: KEYS },
  (_unused, index) => `line.${`${index}`.padStart(3, "0")}`,
);
const sources = Object.fromEntries(names.map((name) => [name, `Pay {{amount}} for ${name}`]));
const translations = Object.fromEntries(
  names.map((name) => [name, BROKEN.includes(name) ? "Trả tiền" : `Trả {{amount}} cho ${name}`]),
);

const tile = (page: Page, key: string, language = "Tiếng Việt") =>
  page.getByRole("button", { name: new RegExp(`^${key.replace(".", "\\.")}, ${language}, `) });
const bar = (page: Page) => page.getByRole("region", { name: "Selected keys" });
const filters = (page: Page) => page.getByRole("group", { name: "Filter by status" });
const title = (page: Page, text: string) => page.getByRole("heading", { name: text, level: 2 });
const pick = (page: Page, key: string) =>
  page.getByRole("checkbox", { name: `Select ${key}` }).check();
const note = (page: Page, text: string | RegExp) =>
  page.getByRole("status").filter({ hasText: text });

async function act(page: Page, button: string): Promise<Locator> {
  await bar(page).getByRole("button", { name: button }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible();
  return dialog;
}

test.describe.configure({ mode: "serial" });

test("a developer approves every match at once, and only translations with an error stay behind", async ({
  browser,
}, testInfo) => {
  test.setTimeout(LONG_SCENARIO_MS);
  const { page } = await signedIn(browser, "dev@acme.test", { viewport: DESKTOP });
  await createProject(page, "Bulk", "vi, ko");
  await importStrings(page, "bulk", sources);
  await importStrings(page, "bulk", translations, { lang: "vi" });

  await open(page, "/p/bulk/strings?langs=vi");
  await expect(title(page, "0 of 120 translations approved")).toBeVisible();
  await filters(page)
    .getByRole("button", { name: /To review/ })
    .click();
  await pick(page, "line.000");
  await expect(bar(page)).toContainText("1 key selected");
  await bar(page).getByRole("button", { name: "Select every match" }).click();
  await expect(bar(page)).toContainText("Every matching key selected");

  const dialog = await act(page, "Approve…");
  await expect(dialog).toContainText("117 translations will be approved.");
  await expect(dialog).toContainText("3 translations have an error and are left out.");
  await expect(title(page, "0 of 120 translations approved")).toBeAttached();
  await page.screenshot({
    path: testInfo.outputPath("bulk-approve-dialog.png"),
    animations: "disabled",
  });
  await dialog.getByRole("button", { name: "Approve", exact: true }).click();

  await expect(note(page, "117 translations approved.")).toBeVisible();
  await expect(title(page, "117 of 120 translations approved")).toBeVisible();
  await expect(bar(page)).toHaveCount(0);
  for (const key of BROKEN) await expect(tile(page, key)).toBeVisible();
  await expect(tile(page, "line.000")).toHaveCount(0);
});

test("undo gives back what the action changed and keeps what somebody wrote since", async ({
  browser,
}) => {
  test.setTimeout(LONG_SCENARIO_MS);
  const { page } = await signedIn(browser, "dev@acme.test", { viewport: DESKTOP });
  await open(page, "/p/bulk/strings?langs=vi");
  for (const key of ["line.001", "line.002", "line.003"]) await pick(page, key);
  const dialog = await act(page, "Clear…");
  await expect(dialog).toContainText("3 translations will be removed.");
  await dialog.getByRole("button", { name: "Clear", exact: true }).click();
  await expect(note(page, "3 translations cleared.")).toBeVisible();
  await expect(tile(page, "line.001")).toHaveAccessibleName(/Missing$/);

  await tile(page, "line.002").click();
  const editor = page.getByRole("complementary", { name: "Translation editor" });
  await editor.getByLabel("Translation", { exact: true }).fill("Viết lại {{amount}}");
  await editor.getByRole("button", { name: "Save" }).click();
  await expect(tile(page, "line.002")).toContainText("Viết lại");
  await page.keyboard.press("Escape");

  await page.getByRole("button", { name: "Undo" }).click();
  await expect(
    note(page, "Undone: 2 changes taken back. 1 item was changed since and stays as it is."),
  ).toBeVisible();
  await expect(tile(page, "line.001")).toHaveAccessibleName(/, Approved/);
  await expect(tile(page, "line.002")).toContainText("Viết lại");
  await expect(tile(page, "line.003")).toHaveAccessibleName(/, Approved/);

  await tile(page, "line.001").click();
  await editor.getByText("History").click();
  await expect(editor.getByRole("listitem").filter({ hasText: "Cleared" })).toBeVisible();
});

test("tags group keys, filter the board by name, beginning and exclusion, and travel with the key", async ({
  browser,
}, testInfo) => {
  test.setTimeout(LONG_SCENARIO_MS);
  const { page } = await signedIn(browser, "dev@acme.test", { viewport: DESKTOP });
  await open(page, "/p/bulk/strings?langs=vi");
  await expect(page.getByLabel("Filter by tag")).toHaveCount(0);

  for (const key of ["line.004", "line.005"]) await pick(page, key);
  let dialog = await act(page, "Add tags…");
  await dialog.getByLabel("Tags").fill("iOS, release-1");
  await dialog.getByRole("button", { name: "Add tags" }).click();
  await expect(note(page, "2 keys tagged.")).toBeVisible();
  await expect(page.getByRole("list", { name: "Tags of line.004" })).toContainText("iOS");

  await page.getByRole("button", { name: "New key" }).click();
  dialog = page.getByRole("dialog", { name: "New key" });
  await dialog.getByLabel("Key name").fill("home.open");
  await dialog.getByLabel("Source text").fill("Open");
  await dialog.getByLabel("Tags").fill("release-2");
  await dialog.getByRole("button", { name: "Add key" }).click();
  await expect(page.getByRole("list", { name: "Tags of home.open" })).toBeAttached();

  const filter = page.getByLabel("Filter by tag");
  await filter.fill("IOS");
  await expect(page.getByRole("checkbox")).toHaveCount(2);
  await filter.fill("release-*, -ios");
  await expect(page.getByRole("checkbox")).toHaveCount(1);
  await expect(page.getByRole("checkbox", { name: "Select home.open" })).toBeVisible();
  await expect(page).toHaveURL(/tags=/);
  await page.screenshot({ path: testInfo.outputPath("tag-filter.png"), animations: "disabled" });

  await filter.fill("no*where");
  await expect(page.getByRole("alert").filter({ hasText: "is not a tag" })).toBeVisible();
  await filter.fill("");
  await expect(page.getByRole("checkbox", { name: "Select line.000" })).toBeVisible();
});

test("deleted keys wait in the trash, and a developer brings them back with their translations", async ({
  browser,
}, testInfo) => {
  test.setTimeout(LONG_SCENARIO_MS);
  const { page } = await signedIn(browser, "dev@acme.test", { viewport: DESKTOP });
  await open(page, "/p/bulk/strings?langs=vi");
  for (const key of ["line.010", "line.011"]) await pick(page, key);
  const dialog = await act(page, "Delete keys…");
  await expect(dialog).toContainText("2 keys and their translations will leave the board");
  await dialog.getByRole("button", { name: "Delete keys" }).click();
  await expect(note(page, "2 keys deleted.")).toBeVisible();
  await expect(tile(page, "line.010")).toHaveCount(0);

  await page.getByRole("link", { name: "Activity" }).click();
  const trash = page.getByRole("region", { name: "Trash" });
  const recent = page.getByRole("region", { name: "Recent actions" });
  await expect(trash.getByRole("row", { name: /line\.010/ })).toBeVisible();
  await page.screenshot({
    path: testInfo.outputPath("activity.png"),
    fullPage: true,
    animations: "disabled",
  });
  await trash.getByRole("button", { name: "Restore line.010" }).click();
  await expect(page.getByText("line.010 is back on the board.")).toBeVisible();
  await expect(trash.getByRole("row", { name: /line\.010/ })).toHaveCount(0);

  const deletion = recent.getByRole("row", { name: /2 keys deleted/ });
  await deletion.getByRole("button", { name: "Undo" }).click();
  await expect(page.getByText(/Undone: 1 change taken back/)).toBeVisible();
  await expect(deletion).toContainText("Undone");
  await expect(trash).toContainText("The trash is empty.");

  await page.getByRole("link", { name: "Strings" }).click();
  await expect(tile(page, "line.010")).toHaveAccessibleName(/, Approved/);
  await expect(tile(page, "line.011")).toHaveAccessibleName(/, Approved/);
});

test("a translator acts on their own languages only, from a phone too", async ({
  browser,
}, testInfo) => {
  test.setTimeout(LONG_SCENARIO_MS);
  const translator = await signedIn(browser, "linh@acme.test", { viewport: PHONE });
  const page = translator.page;
  await open(page, "/p/bulk/strings");
  await pick(page, "line.020");
  await expect(bar(page).getByRole("button", { name: "Delete keys…" })).toHaveCount(0);
  await expect(bar(page).getByRole("button", { name: "Add tags…" })).toHaveCount(0);
  await page.screenshot({
    path: testInfo.outputPath("selection-phone.png"),
    animations: "disabled",
  });
  const request = page.waitForRequest(
    (sent) => sent.method() === "POST" && (sent.postData() ?? "").includes("unapprove"),
  );
  const dialog = await act(page, "Back to review…");
  const sent = await request;
  await expect(dialog).toContainText("1 translation will go back to To review.");
  await dialog.getByRole("button", { name: "Send to review" }).click();
  await expect(note(page, "1 translation sent back to review.")).toBeVisible();

  await page.getByRole("link", { name: "Activity" }).click();
  await expect(page.getByRole("region", { name: "Trash" })).toHaveCount(0);
  const mine = page.getByRole("row", { name: /1 translation sent back to review/ });
  await expect(mine.getByRole("button", { name: "Undo" })).toBeVisible();
  const others = page.getByRole("row", { name: /2 keys tagged/ });
  await expect(others.getByRole("button", { name: "Undo" })).toHaveCount(0);

  const forged = await translator.context.request.post(sent.url(), {
    headers: await sent.allHeaders(),
    data: (sent.postData() ?? "").replaceAll('"vi"', '"fr"').replaceAll('"ko"', '"fr"'),
  });
  expect(await forged.text()).toContain("You are not assigned to translate any language shown.");
});
