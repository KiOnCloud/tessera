import { readFile } from "node:fs/promises";
import { expect, type Page, test } from "@playwright/test";
import { createProject, importStrings, open, signedIn } from "./helpers";

const LONG_SCENARIO_MS = 120_000;
const tile = (page: Page, key: string) =>
  page.getByRole("button", { name: new RegExp(`^${key.replace(".", "\\.")}, Tiếng Việt, `) });
const editorOf = (page: Page) => page.getByRole("complementary", { name: "Translation editor" });
const memory = (page: Page) => page.getByRole("region", { name: "Translation memory" });

const tmx = `<?xml version="1.0" encoding="UTF-8"?>
<tmx version="1.4"><header srclang="en-US" creationtool="Other tool"/><body>
<tu><tuv xml:lang="en-US"><seg>Track your parcel</seg></tuv><tuv xml:lang="vi-VN"><seg>Theo dõi kiện hàng</seg></tuv><tuv xml:lang="de-DE"><seg>Sendung verfolgen</seg></tuv></tu>
</body></tmx>`;

test("an approved text is filled into new keys, suggested for similar ones, and can be undone", async ({
  browser,
}, testInfo) => {
  test.setTimeout(LONG_SCENARIO_MS);
  const { page, context } = await signedIn(browser, "dev@acme.test", {
    viewport: { width: 1440, height: 1000 },
  });
  await createProject(page, "Recall", "vi");
  await importStrings(page, "recall", {
    "cart.pay": "Pay with your card",
    "cart.title": "Your cart",
  });
  await importStrings(
    page,
    "recall",
    { "cart.pay": "Thanh toán bằng thẻ của bạn", "cart.title": "Giỏ hàng của bạn" },
    { lang: "vi", status: "approved" },
  );

  await importStrings(page, "recall", {
    "cart.pay": "Pay with your card",
    "cart.title": "Your cart",
    "order.pay": "Pay with your card",
    "order.pay2": "Pay with your new card",
  });
  await expect(page.getByRole("status")).toContainText("1 tile filled from memory");

  await page.getByRole("link", { name: "Strings" }).click();
  await expect(tile(page, "order.pay")).toHaveAccessibleName(
    "order.pay, Tiếng Việt, From memory: Thanh toán bằng thẻ của bạn",
  );
  await expect(tile(page, "order.pay2")).toHaveAccessibleName(/Missing$/);
  await tile(page, "order.pay").click();
  const editor = editorOf(page);
  await expect(editor.getByText("The same text was approved before.")).toBeVisible();
  await editor.getByText("History").click();
  await expect(editor.getByText(/From memory, by Dao Developer · To review/)).toBeVisible();

  await tile(page, "order.pay2").click();
  const suggestions = editor.getByRole("region", { name: "From memory" });
  await expect(suggestions.getByRole("listitem")).toHaveCount(1);
  await expect(suggestions).toContainText("Pay with your card");
  await expect(suggestions).toContainText("Recall · cart.pay");
  await suggestions.getByRole("button", { name: "Use Thanh toán bằng thẻ của bạn" }).click();
  await expect(editor.getByLabel("Translation", { exact: true })).toHaveValue(
    "Thanh toán bằng thẻ của bạn",
  );
  await page.screenshot({ path: testInfo.outputPath("memory-suggestions.png") });
  await page.keyboard.press("Escape");

  await page.getByRole("link", { name: "Activity" }).click();
  const entry = page.getByRole("row", { name: /1 tile filled from memory/ });
  await entry.getByRole("button", { name: "Undo" }).click();
  await expect(page.getByRole("status").first()).toContainText("1 change taken back");

  await page.getByRole("link", { name: "Strings" }).click();
  await expect(tile(page, "order.pay")).toHaveAccessibleName(/Missing$/);
  await page.getByRole("checkbox", { name: "Select order.pay", exact: true }).check();
  await page.getByRole("button", { name: "Fill from memory…" }).click();
  const dialog = page.getByRole("dialog", { name: "Fill from translation memory" });
  await expect(dialog).toContainText("1 missing tile will get a translation approved before.");
  await dialog.getByRole("button", { name: "Fill", exact: true }).click();
  await expect(tile(page, "order.pay")).toHaveAccessibleName(/From memory: /);
  await context.close();
});

test("a memory file fills new keys, and two projects exchange texts only when both share", async ({
  browser,
}, testInfo) => {
  test.setTimeout(LONG_SCENARIO_MS);
  const { page, context } = await signedIn(browser, "dev@acme.test");
  await createProject(page, "Parcel one", "vi");
  await createProject(page, "Parcel two", "vi");

  await open(page, "/p/parcel-one/settings");
  await memory(page)
    .getByLabel("TMX file")
    .setInputFiles({
      name: "old-tool.tmx",
      mimeType: "application/xml",
      buffer: Buffer.from(tmx),
    });
  await memory(page).getByRole("button", { name: "Import memory" }).click();
  await expect(memory(page).getByRole("status")).toHaveText(
    "1 translation imported from old-tool.tmx. Left out: 1 in a language this project does not have.",
  );
  await expect(memory(page).getByRole("row", { name: /old-tool\.tmx/ })).toContainText("1");
  await page.screenshot({ path: testInfo.outputPath("memory-settings.png"), fullPage: true });

  const [download] = await Promise.all([
    page.waitForEvent("download"),
    memory(page).getByRole("link", { name: "Export memory" }).click(),
  ]);
  expect(download.suggestedFilename()).toBe("parcel-one.tmx");
  expect(await readFile(await download.path(), "utf8")).toContain("Theo dõi kiện hàng");

  const filled = async (slug: string, key: string) => {
    await importStrings(page, slug, { [key]: "Track your parcel" });
    return page.getByRole("status").innerText();
  };
  const shareFrom = async (slug: string) => {
    await open(page, `/p/${slug}/settings`);
    const box = memory(page).getByLabel("Share with other projects of this workspace");
    await expect(box).not.toBeChecked();
    await box.click();
    await expect(box).toBeChecked();
    await expect(box).toBeEnabled();
  };
  expect(await filled("parcel-one", "track")).toContain("1 tile filled from memory");
  expect(await filled("parcel-two", "first")).toContain("0 tiles filled from memory");
  await shareFrom("parcel-two");
  expect(await filled("parcel-two", "second")).toContain("0 tiles filled from memory");
  await shareFrom("parcel-one");
  expect(await filled("parcel-two", "third")).toContain("1 tile filled from memory");

  await open(page, "/p/parcel-one/settings");
  await memory(page).getByRole("button", { name: "Forget old-tool.tmx" }).click();
  await expect(memory(page).getByText("No file imported yet.")).toBeVisible();
  await memory(page)
    .getByLabel("TMX file")
    .setInputFiles({ name: "bad.tmx", mimeType: "application/xml", buffer: Buffer.from("{}") });
  await memory(page).getByRole("button", { name: "Import memory" }).click();
  await expect(memory(page).getByRole("alert").filter({ hasText: "not a TMX file" })).toBeVisible();
  await context.close();
});

test("a developer writes what AI should know, and a translator does not see those settings", async ({
  browser,
}) => {
  const developer = await signedIn(browser, "dev@acme.test");
  const page = developer.page;
  await createProject(page, "Notes", "vi");
  const notes = page.getByRole("region", { name: "What AI should know" });
  await notes.getByLabel("About this product").fill("A parcel tracker for shops.");
  await notes.getByLabel("Note for Tiếng Việt").fill("Call the reader bạn.");
  await notes.getByRole("button", { name: "Save notes" }).click();
  await expect(notes.getByRole("status")).toHaveText("Notes saved.");
  await open(page, "/p/notes/settings");
  await expect(notes.getByLabel("About this product")).toHaveValue("A parcel tracker for shops.");
  await expect(notes.getByLabel("Note for Tiếng Việt")).toHaveValue("Call the reader bạn.");
  await developer.context.close();

  const translator = await signedIn(browser, "linh@acme.test");
  await open(translator.page, "/p/notes/settings");
  await expect(translator.page.getByRole("region", { name: "AI drafts" })).toBeVisible();
  await expect(memory(translator.page)).toHaveCount(0);
  const refused = await translator.page.request.get("/api/p/notes/memory");
  expect(refused.status()).toBe(403);
  await translator.context.close();
});
