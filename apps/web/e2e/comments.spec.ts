import { expect, type Page, test } from "@playwright/test";
import { createProject, importStrings, open, signedIn } from "./helpers";

test.describe.configure({ mode: "serial" });

const editor = (page: Page) => page.getByRole("complementary", { name: "Translation editor" });
const comments = (page: Page) => editor(page).getByRole("region", { name: "Comments" });
const bell = (page: Page) => page.getByRole("button", { name: /^Notifications/ });
const panel = (page: Page) => page.locator("[popover]");
const about = (page: Page, what: string) => comments(page).getByRole("article", { name: what });
const tile = (page: Page, key: string, language: string) =>
  page.getByRole("button", { name: new RegExp(`^${key.replace(".", "\\.")}, ${language}`) });

async function openTile(page: Page, key: string, language: string) {
  await tile(page, key, language).click();
  await expect(tile(page, key, language)).toHaveAttribute("aria-expanded", "true");
}

async function write(page: Page, text: string) {
  await comments(page).getByLabel("Write a comment").fill(text);
  await comments(page).getByRole("button", { name: "Send comment" }).click();
  await expect(comments(page).getByLabel("Write a comment")).toHaveValue("");
}

test("a question names a person, who finds it at the bell, answers and closes it", async ({
  browser,
}, testInfo) => {
  const owner = await signedIn(browser, "owner@acme.test");
  await createProject(owner.page, "Questions", "vi, ja");
  await importStrings(owner.page, "questions", { "cart.pay": "Pay", "cart.total": "Total" });
  await open(owner.page, "/p/questions/strings");
  await openTile(owner.page, "cart.pay", "Tiếng Việt");

  const input = comments(owner.page).getByLabel("Write a comment");
  await input.pressSequentially("Is this a button, @li");
  const people = comments(owner.page).getByRole("listbox", { name: "People in this project" });
  await expect(people.getByRole("option")).toHaveCount(1);
  await owner.page.screenshot({
    path: testInfo.outputPath("naming-a-person.png"),
    animations: "disabled",
  });
  await input.press("Escape");
  await expect(people).toHaveCount(0);
  await expect(editor(owner.page)).toBeVisible();
  await input.press("Backspace");
  const named = await input.evaluate((node: HTMLTextAreaElement) => {
    const options = { key: "Enter", bubbles: true, cancelable: true };
    node.dispatchEvent(new KeyboardEvent("keydown", options));
    return { text: node.value, afterCaret: node.value.slice(node.selectionStart) };
  });
  expect(named).toEqual({ text: expect.stringMatching(/@Linh.* $/), afterCaret: "" });
  await input.pressSequentially("or a title?");
  await comments(owner.page).getByRole("button", { name: "Send comment" }).click();
  const asked = about(owner.page, "About Tiếng Việt");
  await expect(asked).toContainText("or a title?");
  await expect(asked.locator(".comment-person")).toHaveText(/^@Linh/);
  await expect(tile(owner.page, "cart.pay", "Tiếng Việt")).toHaveAccessibleName(/1 open comment/);
  await expect(bell(owner.page)).toHaveAccessibleName("Notifications");

  const linh = await signedIn(browser, "linh@acme.test");
  await expect(bell(linh.page)).toHaveAccessibleName(/, 1 unread$/);
  await bell(linh.page).click();
  await expect(panel(linh.page).getByText("Olivia Owner named you")).toBeVisible();
  await expect(panel(linh.page).getByText("Waiting for you")).toBeVisible();
  await linh.page.screenshot({ path: testInfo.outputPath("bell.png"), animations: "disabled" });
  await panel(linh.page)
    .getByRole("link", { name: /named you/ })
    .click();
  await expect(linh.page).toHaveURL(/\/p\/questions\/strings\?.*thread=/);
  await expect(bell(linh.page)).toHaveAccessibleName("Notifications");
  const thread = about(linh.page, "About Tiếng Việt");
  await thread.getByRole("button", { name: "Answer" }).click();
  await thread.getByLabel("Write an answer").fill("A button.");
  await thread.getByRole("button", { name: "Send answer" }).click();
  await expect(thread).toContainText("A button.");
  await linh.page.screenshot({ path: testInfo.outputPath("thread.png"), fullPage: true });
  await thread.getByRole("button", { name: "Close thread" }).click();
  await expect(thread.getByRole("button", { name: "Open again" })).toBeVisible();
  await expect(tile(linh.page, "cart.pay", "Tiếng Việt")).not.toHaveAccessibleName(/open comment/);

  await open(owner.page, "/p/questions/strings");
  await expect(bell(owner.page)).toHaveAccessibleName(/, 1 unread$/);
  await bell(owner.page).click();
  await panel(owner.page).getByRole("button", { name: "Mark all as read" }).click();
  await expect(bell(owner.page)).toHaveAccessibleName("Notifications");
  await panel(owner.page)
    .getByRole("link", { name: /answered/ })
    .click();
  await expect(about(owner.page, "About Tiếng Việt")).toContainText("Closed by Linh");
  await bell(owner.page).click();
  await expect(panel(owner.page)).toBeVisible();
  await owner.page.keyboard.press("Escape");
  await expect(panel(owner.page)).toBeHidden();
  await expect(editor(owner.page)).toBeVisible();
  await linh.context.close();
  await owner.context.close();
});

test("comments can be about the whole string, be filtered, changed and deleted", async ({
  browser,
}, testInfo) => {
  const { context, page } = await signedIn(browser, "owner@acme.test");
  await open(page, "/p/questions/strings");
  await openTile(page, "cart.total", "日本語");
  await comments(page).getByLabel("About").selectOption({ label: "About the whole string" });
  await write(page, "Does this include tax, @Mai Vendor?");
  await expect(comments(page).getByText("Mai Vendor has no access to this project")).toBeVisible();
  await expect(page.locator(".source-card", { hasText: "cart.total" })).toContainText(
    "1 open comment",
  );
  await page.screenshot({ path: testInfo.outputPath("whole-string.png"), fullPage: true });

  await page.getByRole("button", { name: "Open comments" }).click();
  await expect(page).toHaveURL(/comments=open/);
  await expect(page.locator(".source-card")).toHaveCount(1);

  const thread = about(page, "About the whole string");
  await thread.getByRole("button", { name: "Edit comment" }).click();
  await thread.getByLabel("Text of the comment").fill("Does this include VAT?");
  await thread.getByRole("button", { name: "Save" }).click();
  await expect(thread).toContainText("Does this include VAT?");
  await expect(thread).toContainText("edited");
  await thread.getByRole("button", { name: "Delete comment" }).click();
  await expect(comments(page)).toContainText("Nobody asked about this yet.");
  await expect(page.locator(".source-card")).toHaveCount(0);

  await page.getByRole("button", { name: "Show all strings" }).click();
  await openTile(page, "cart.pay", "日本語");
  await comments(page).getByLabel("Write a comment").fill("half a thou");
  await openTile(page, "cart.total", "日本語");
  await openTile(page, "cart.pay", "日本語");
  await expect(comments(page).getByLabel("Write a comment")).toHaveValue("half a thou");
  await context.close();
});

test("a person mutes a project and reads a comment on a phone", async ({ browser }, testInfo) => {
  const owner = await signedIn(browser, "owner@acme.test");
  const linh = await signedIn(browser, "linh@acme.test", {
    viewport: { width: 390, height: 844 },
  });
  await open(linh.page, "/account");
  await expect(linh.page.getByText("This server does not send email.")).toBeVisible();
  await linh.page.getByLabel("Questions", { exact: true }).uncheck();
  await expect(linh.page.getByText("Saved.")).toBeVisible();
  await linh.page.screenshot({ path: testInfo.outputPath("hearing.png"), fullPage: true });

  await open(owner.page, "/p/questions/strings");
  await openTile(owner.page, "cart.total", "Tiếng Việt");
  await write(owner.page, "@Linh one more question");
  await expect(comments(owner.page)).toContainText("one more question");
  await open(linh.page, "/account");
  await expect(bell(linh.page)).toHaveAccessibleName("Notifications");

  await linh.page.getByLabel("Questions", { exact: true }).check();
  await expect(linh.page.getByText("Saved.")).toBeVisible();
  await bell(linh.page).click();
  const sideways = await linh.page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(sideways).toBeLessThanOrEqual(0);
  await linh.page.screenshot({
    path: testInfo.outputPath("bell-phone.png"),
    animations: "disabled",
  });
  await linh.page.keyboard.press("Escape");
  await expect(panel(linh.page)).toBeHidden();

  await open(linh.page, "/n/no-such-comment");
  await expect(
    linh.page.getByText("This comment does not exist, or it was deleted."),
  ).toBeVisible();
  await linh.context.close();
  await owner.context.close();
});
