import { writeFile } from "node:fs/promises";
import { expect, type Locator, type Page, test } from "@playwright/test";
import { open, signedIn } from "./helpers";

const onWorkers = process.env.E2E_TARGET === "workers";
const SCALE_KEYS = 2000;
const FIRST_PAGE_BUDGET_MS = 1000;
const LONG_FRAME_MS = 50;
const LONG_SCENARIO_MS = 120_000;

const tile = (page: Page, key: string, language: string) =>
  page.getByRole("button", { name: new RegExp(`^${key.replace(".", "\\.")}, ${language}, `) });
const editorOf = (page: Page) => page.getByRole("complementary", { name: "Translation editor" });
const chips = (page: Page) => page.getByRole("group", { name: "Languages shown" });
const filters = (page: Page) => page.getByRole("group", { name: "Filter by status" });
const title = (page: Page, text: string) => page.getByRole("heading", { name: text, level: 2 });
const sourceKey = (page: Page, name: string) => page.getByText(name, { exact: true });

async function addKey(page: Page, name: string, sourceText: string, context: string) {
  await page.getByRole("button", { name: "New key" }).click();
  const dialog = page.getByRole("dialog", { name: "New key" });
  await dialog.getByLabel("Key name").fill(name);
  await dialog.getByLabel("Source text").fill(sourceText);
  await dialog.getByLabel("Context").fill(context);
  await dialog.getByRole("button", { name: "Add key" }).click();
  await expect(dialog).toHaveCount(0);
}

const styleOf = (target: Locator, property: string) =>
  target.evaluate((node, name) => getComputedStyle(node).getPropertyValue(name), property);

test("a developer adds a key, translates and approves it, filters the board and edits the source", async ({
  browser,
}, testInfo) => {
  test.setTimeout(LONG_SCENARIO_MS);
  const developer = await signedIn(browser, "dev@acme.test", {
    viewport: { width: 1440, height: 900 },
  });
  const page = developer.page;
  await open(page, "/p/demo/settings");
  const languages = page.getByRole("region", { name: "Target languages" });
  await languages.getByLabel("Language code").fill("ja");
  await languages.getByRole("button", { name: "Add language" }).click();
  await expect(languages.getByRole("row", { name: "ja" })).toBeVisible();

  await page.getByRole("link", { name: "Strings" }).click();
  await expect(page).toHaveURL(/\/p\/demo\/strings$/);
  await expect(title(page, "1 of 6 translations approved")).toBeVisible();
  await expect(chips(page).getByRole("button", { name: /Tiếng Việt 33%/ })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect(chips(page).getByRole("button", { name: /日本語 0%/ })).toHaveAttribute(
    "aria-pressed",
    "true",
  );

  await addKey(
    page,
    "order.ready",
    "Your order is ready for pickup at {{store}}",
    "Push notification",
  );
  await expect(sourceKey(page, "order.ready")).toBeVisible();
  await expect(page.getByTitle("Glossary term: pickup")).toHaveText("pickup");
  await expect(title(page, "1 of 8 translations approved")).toBeVisible();

  const ready = tile(page, "order.ready", "Tiếng Việt");
  await expect(ready).toHaveAccessibleName(/Missing$/);
  await ready.click();
  await expect(page).toHaveURL(/key=[^&]+&lang=vi/);
  const editor = editorOf(page);
  const input = editor.getByLabel("Translation");
  const approve = editor.getByRole("button", { name: /^Approve/ });
  await expect(input).toBeFocused();
  await expect(editor.getByText("Not translated yet.")).toBeVisible();
  await expect(approve).toBeDisabled();

  await input.fill("Đơn của bạn đã sẵn sàng để nhận tại quầy ở {{store}}");
  await expect(editor.getByText("Placeholders match the source.")).toBeVisible();
  await editor.getByRole("button", { name: "Save draft" }).click();
  await expect(ready).toHaveAccessibleName(/Edited · Dao: Đơn của bạn/);
  await expect(editor.getByText("Edited by Dao Developer. Not approved yet.")).toBeVisible();

  await input.fill("Đơn của bạn đã sẵn sàng để nhận tại quầy");
  await expect(editor.getByText("Missing {{store}}. Approval is blocked.")).toBeVisible();
  await expect(approve).toBeDisabled();
  await input.fill("Đơn của bạn đã sẵn sàng, nhận tại quầy ở {{store}}");
  await expect(approve).toBeEnabled();
  await expect(approve).toHaveText("Approve and next");

  await input.press("Control+Enter");
  await expect(ready).toHaveAccessibleName(/Approved: Đơn của bạn đã sẵn sàng, nhận tại quầy/);
  await expect(title(page, "2 of 8 translations approved")).toBeVisible();
  await expect(editor.getByText("checkout.pay", { exact: true })).toBeVisible();
  await expect(tile(page, "checkout.pay", "Tiếng Việt")).toHaveAttribute("aria-expanded", "true");

  await ready.click();
  await editor.getByText("History", { exact: true }).click();
  await expect(editor.getByRole("listitem").filter({ hasText: "Dao Developer" })).toHaveCount(2);
  await expect(editor.getByRole("listitem").filter({ hasText: "Approved" })).toHaveCount(1);

  await page.keyboard.press("Escape");
  await expect(editor).toBeHidden();
  await expect(ready).toBeFocused();
  await expect(page).toHaveURL(/\/p\/demo\/strings$/);

  await filters(page).getByRole("button", { name: "To review 2" }).click();
  await expect(page).toHaveURL(/status=review/);
  await expect(sourceKey(page, "checkout.pay")).toBeVisible();
  await expect(sourceKey(page, "home.greeting")).toBeVisible();
  await expect(sourceKey(page, "cart.empty")).toBeHidden();
  await expect(sourceKey(page, "order.ready")).toBeHidden();

  await chips(page)
    .getByRole("button", { name: /日本語/ })
    .click();
  await expect(chips(page).getByRole("button", { name: /日本語/ })).toHaveAttribute(
    "aria-pressed",
    "false",
  );
  await expect(page).toHaveURL(/langs=vi/);
  await expect(tile(page, "checkout.pay", "日本語")).toBeHidden();
  await expect(title(page, "2 of 4 translations approved")).toBeVisible();

  await tile(page, "checkout.pay", "Tiếng Việt").click();
  await expect(input).toHaveValue("Thanh toán {{amount}}");
  const link = new URL(page.url());
  const shared = await developer.context.newPage();
  await open(shared, link.pathname + link.search);
  await expect(filters(shared).getByRole("button", { name: /To review/ })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect(chips(shared).getByRole("button", { name: /日本語/ })).toHaveAttribute(
    "aria-pressed",
    "false",
  );
  await expect(editorOf(shared).getByText("checkout.pay", { exact: true })).toBeVisible();
  await expect(editorOf(shared).getByLabel("Translation")).toHaveValue("Thanh toán {{amount}}");
  await expect(sourceKey(shared, "cart.empty")).toBeHidden();

  const outsideList = `q=cart&key=${link.searchParams.get("key")}&lang=vi`;
  await open(shared, `${link.pathname}?${outsideList}`);
  await expect(shared.getByLabel("Search keys and text")).toHaveValue("cart");
  await expect(sourceKey(shared, "cart.empty")).toBeVisible();
  await expect(sourceKey(shared, "home.greeting")).toHaveCount(0);
  await expect(editorOf(shared).getByText("checkout.pay", { exact: true })).toBeVisible();

  await shared.getByLabel("Search keys and text").fill("no such string");
  await expect(shared.getByText("Nothing left here")).toBeVisible();
  await shared.getByRole("button", { name: "Show all strings" }).click();
  await expect(shared.getByLabel("Search keys and text")).toHaveValue("");
  await expect(sourceKey(shared, "home.greeting")).toBeVisible();
  await shared.close();

  await filters(page).getByRole("button", { name: /^All/ }).click();
  await ready.click();
  await editor.getByRole("button", { name: "Edit source" }).click();
  const sourceDialog = page.getByRole("dialog", { name: "Edit order.ready" });
  await expect(sourceDialog.getByRole("status")).toHaveCount(0);
  await sourceDialog
    .getByLabel("Source text")
    .fill("Your order is ready for pickup at {{store}} now");
  await expect(sourceDialog.getByRole("status")).toHaveText(
    "1 approved translation goes back to To review. Every translation of this key is marked Stale.",
  );
  await sourceDialog.getByRole("button", { name: "Save source" }).click();
  await expect(sourceDialog).toHaveCount(0);
  await expect(ready).toHaveAccessibleName(/Source changed: Đơn của bạn/);
  await expect(title(page, "1 of 4 translations approved")).toBeVisible();
  await expect(
    editor.getByText("The source changed after this translation was written."),
  ).toBeVisible();
  await page.screenshot({
    path: testInfo.outputPath("strings-1440-editor-open.png"),
    animations: "disabled",
  });

  await page.keyboard.press("Escape");
  await addKey(page, "old.banner", "Summer sale", "Removed banner");
  await tile(page, "old.banner", "Tiếng Việt").click();
  await editor.getByRole("button", { name: "Edit source" }).click();
  const removal = page.getByRole("dialog", { name: "Edit old.banner" });
  await removal.getByRole("button", { name: "Delete key…" }).click();
  await removal.getByRole("button", { name: "Delete key", exact: true }).click();
  await expect(removal).toHaveCount(0);
  await expect(sourceKey(page, "old.banner")).toHaveCount(0);
  await expect(editor).toBeHidden();
  await chips(page)
    .getByRole("button", { name: /日本語/ })
    .click();
  await expect(title(page, "1 of 8 translations approved")).toBeVisible();
  await page.screenshot({
    path: testInfo.outputPath("strings-1440-board.png"),
    fullPage: true,
    animations: "disabled",
  });
});

test("a translator works on a phone with the keyboard, with reduced motion, and a refused save is undone", async ({
  browser,
}, testInfo) => {
  test.setTimeout(LONG_SCENARIO_MS);
  const translator = await signedIn(browser, "linh@acme.test", {
    viewport: { width: 390, height: 844 },
    reducedMotion: "reduce",
  });
  const page = translator.page;
  await open(page, "/p/demo");
  await expect(page).toHaveURL(/\/p\/demo\/strings$/);
  await expect(page.getByRole("button", { name: "New key" })).toHaveCount(0);
  await expect(chips(page).getByRole("button", { name: /Tiếng Việt/ })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect(chips(page).getByRole("button", { name: /日本語/ })).toHaveAttribute(
    "aria-pressed",
    "false",
  );
  const pageFitsScreen = () =>
    page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
  const boardScrollsInFrame = () =>
    page.locator(".board-scroll").evaluate((frame) => frame.scrollWidth > frame.clientWidth);
  expect(await pageFitsScreen()).toBe(true);
  expect(await boardScrollsInFrame()).toBe(false);
  expect(await styleOf(filters(page).getByRole("button", { name: /To review/ }), "height")).toBe(
    await styleOf(filters(page).getByRole("button", { name: /^All/ }), "height"),
  );

  const greeting = tile(page, "home.greeting", "Tiếng Việt");
  expect(await styleOf(greeting, "transition-duration")).toBe("0s");
  expect(await styleOf(page.locator(".board-row").first(), "animation-name")).toBe("none");
  await page.screenshot({
    path: testInfo.outputPath("strings-390-board.png"),
    fullPage: true,
    animations: "disabled",
  });

  await greeting.focus();
  await page.keyboard.press("Enter");
  const editor = editorOf(page);
  const input = editor.getByLabel("Translation");
  await expect(input).toBeFocused();
  expect(await styleOf(editor, "position")).toBe("fixed");
  await expect(editor.getByRole("button", { name: "Edit source" })).toHaveCount(0);
  await expect(editor.getByText("Missing {{name}}. Approval is blocked.")).toBeVisible();
  await expect(editor.getByRole("button", { name: /^Approve/ })).toBeDisabled();
  await page.screenshot({
    path: testInfo.outputPath("strings-390-editor-open.png"),
    animations: "disabled",
  });

  let refusing = true;
  await page.route("**/*", (route) => {
    const request = route.request();
    const saving = request.method() === "POST" && (request.postData() ?? "").includes("{{name}}");
    return refusing && saving ? route.abort() : route.continue();
  });
  await page.keyboard.press("Control+A");
  await page.keyboard.type("Chào buổi sáng, {{name}}");
  await expect(editor.getByText("Placeholders match the source.")).toBeVisible();
  await page.keyboard.press("Control+Enter");
  await expect(editor.getByRole("alert")).toContainText(
    "home.greeting in Tiếng Việt was not saved.",
  );
  await expect(greeting).toHaveAccessibleName(/Imported: Chào buổi sáng$/);
  await expect(title(page, "1 of 4 translations approved")).toBeVisible();
  await expect(tile(page, "order.ready", "Tiếng Việt")).toHaveAttribute("aria-expanded", "true");
  await expect(input).toBeFocused();

  refusing = false;
  await greeting.focus();
  await page.keyboard.press("Enter");
  await expect(input).toHaveValue("Chào buổi sáng, {{name}}");
  await page.keyboard.press("Control+Enter");
  await expect(greeting).toHaveAccessibleName(/Approved: Chào buổi sáng, {{name}}$/);
  await expect(title(page, "2 of 4 translations approved")).toBeVisible();
  const next = tile(page, "order.ready", "Tiếng Việt");
  await expect(next).toHaveAttribute("aria-expanded", "true");
  await page.keyboard.press("Escape");
  await expect(editor).toBeHidden();
  await expect(next).toBeFocused();

  await page.reload({ waitUntil: "networkidle" });
  await expect(greeting).toHaveAccessibleName(/Approved: Chào buổi sáng, {{name}}$/);

  await chips(page)
    .getByRole("button", { name: /日本語/ })
    .click();
  await expect(tile(page, "cart.empty", "日本語")).toBeVisible();
  expect(await pageFitsScreen()).toBe(true);
  expect(await boardScrollsInFrame()).toBe(true);
  await tile(page, "cart.empty", "日本語").click();
  await expect(editor.getByText("You are not assigned to translate 日本語.")).toBeVisible();
  await expect(input).toHaveAttribute("readonly", "");
  await expect(editor.getByRole("button", { name: /^Approve/ })).toHaveCount(0);
});

test("a board of 2,000 keys shows its first page at once and keeps few rows in the page while scrolling", async ({
  browser,
}, testInfo) => {
  test.setTimeout(LONG_SCENARIO_MS);
  const developer = await signedIn(browser, "dev@acme.test", {
    viewport: { width: 1440, height: 900 },
  });
  const page = developer.page;
  await page.getByRole("link", { name: "New project" }).click();
  await page.getByLabel("Project name").fill("Scale");
  await page.getByLabel("Target languages").fill("vi");
  await page.getByRole("button", { name: "Create project" }).click();
  await expect(page).toHaveURL(/\/p\/scale\/settings$/);

  const entries = Array.from({ length: SCALE_KEYS }, (_unused, index) => [
    `scale.k${String(index + 1).padStart(4, "0")}`,
    `String number ${index + 1} for {{name}}`,
  ]);
  await page.getByRole("link", { name: "Files" }).click();
  await page.getByLabel("File", { exact: true }).setInputFiles({
    name: "en.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify(Object.fromEntries(entries), null, 2)),
  });
  await page.getByRole("button", { name: "Preview import" }).click();
  await page.getByRole("button", { name: "Apply import" }).click();
  await expect(page.getByRole("status")).toContainText("Imported en.json", { timeout: 60_000 });

  await page.goto("/p/scale/strings", { waitUntil: "load" });
  await expect(sourceKey(page, "scale.k0001")).toBeVisible();
  const firstPaintMs = await page.evaluate(
    () =>
      new Promise<number>((resolve) => {
        new PerformanceObserver((list) => {
          const paint = list.getEntriesByName("first-contentful-paint")[0];
          if (paint !== undefined) resolve(paint.startTime);
        }).observe({ type: "paint", buffered: true });
      }),
  );
  await expect(title(page, "0 of 2,000 translations approved")).toBeVisible();
  await page.waitForLoadState("networkidle");
  const rows = page.locator(".board-row-virtual");
  expect(await rows.count()).toBeLessThan(40);

  const frames = await page.evaluate(
    () =>
      new Promise<number[]>((resolve) => {
        const gaps: number[] = [];
        let last = performance.now();
        const step = () => {
          const now = performance.now();
          gaps.push(now - last);
          last = now;
          window.scrollBy(0, 90);
          if (gaps.length < 360) requestAnimationFrame(step);
          else resolve(gaps);
        };
        requestAnimationFrame(step);
      }),
  );
  const ordered = [...frames].sort((a, b) => a - b);
  const median = ordered[Math.floor(ordered.length / 2)] ?? 0;
  const longFrames = frames.filter((gap) => gap > LONG_FRAME_MS).length;
  await page.waitForLoadState("networkidle");
  const lastIndex = await rows
    .last()
    .evaluate((row) => Number((row as HTMLElement).dataset.index ?? 0));
  await writeFile(
    testInfo.outputPath("scale-measurements.txt"),
    [
      `first contentful paint: ${Math.round(firstPaintMs)} ms`,
      `scroll frames: ${frames.length}, median ${median.toFixed(1)} ms, longest ${(ordered.at(-1) ?? 0).toFixed(1)} ms`,
      `frames over ${LONG_FRAME_MS} ms: ${longFrames}`,
      `last row index after scrolling: ${lastIndex}`,
      "",
    ].join("\n"),
  );

  expect(lastIndex).toBeGreaterThan(100);
  expect(await rows.count()).toBeLessThan(40);
  expect(longFrames).toBeLessThanOrEqual(frames.length * 0.05);
  if (!onWorkers) expect(firstPaintMs).toBeLessThan(FIRST_PAGE_BUDGET_MS);
});
