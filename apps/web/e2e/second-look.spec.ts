import { expect, type Page, test } from "@playwright/test";
import { type ClaudeStub, draftOf, startClaudeStub } from "./claude-stub";
import { createProject, importStrings, open, password } from "./helpers";
import { improved, SECOND_MODEL, type SecondReader, startSecondReader } from "./optional-features";

const CONSENT = "Let OpenAI take a second look at drafts";

const ai = (page: Page) => page.getByRole("region", { name: "AI drafts" });
const tile = (page: Page, key: string) =>
  page.getByRole("button", { name: new RegExp(`^${key.replace(".", "\\.")}, Tiếng Việt, `) });
const editorOf = (page: Page) => page.getByRole("complementary", { name: "Translation editor" });

async function draft(page: Page, key: string) {
  await open(page, "/p/shop/strings");
  await tile(page, key).click();
  await editorOf(page).getByRole("button", { name: "Draft with AI" }).click();
}

let claude: ClaudeStub;
let reader: SecondReader;
test.beforeAll(async () => {
  [claude, reader] = await Promise.all([startClaudeStub(), startSecondReader()]);
});
test.afterAll(async () => {
  await Promise.all([claude.stop(), reader.stop()]);
});

test("another company reads the drafts only after an owner allowed it, and the history says whose word was last", async ({
  page,
  browser,
}, testInfo) => {
  test.setTimeout(180_000);
  await page.setViewportSize({ width: 1440, height: 1000 });
  await open(page, "/sign-up");
  await page.getByLabel("Name").fill("Olivia Owner");
  await page.getByLabel("Email").fill("owner@acme.test");
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Create account" }).click();
  await page.getByLabel("Workspace name").fill("Acme");
  await page.getByRole("button", { name: "Create workspace" }).click();
  await expect(page.getByRole("heading", { name: "Acme" })).toBeVisible();
  await createProject(page, "Shop", "vi");
  await importStrings(page, "shop", {
    "a.first": "Your cart",
    "b.second": "Pay now",
    "c.third": "Log out",
  });

  await draft(page, "a.first");
  await expect(tile(page, "a.first")).toHaveAccessibleName(new RegExp(`${draftOf("Your cart")}$`));
  expect(claude.calls).toHaveLength(1);
  expect(reader.documents).toHaveLength(0);

  await open(page, "/team");
  await page.getByRole("button", { name: "Invite member" }).click();
  const dialog = page.getByRole("dialog", { name: "Invite a member" });
  await dialog.getByLabel("Email").fill("dev@acme.test");
  await dialog.getByLabel("Role").selectOption({ label: "Developer" });
  await dialog.getByRole("button", { name: "Create invitation" }).click();
  const link = await page.getByLabel("Invite link").innerText();
  const visitor = await browser.newContext();
  const invited = await visitor.newPage();
  await open(invited, link);
  await expect(invited.getByText("to the Claude API")).toBeVisible();
  await expect(invited.getByText("OpenAI")).toHaveCount(0);

  await open(page, "/p/shop/settings");
  await expect(ai(page).getByLabel(CONSENT)).not.toBeChecked();
  await expect(ai(page)).not.toContainText("for a second look");
  await ai(page).getByLabel(CONSENT).click();
  await expect(ai(page).getByLabel(CONSENT)).toBeChecked();
  await expect(ai(page)).toContainText("goes to models of OpenAI for a second look");

  await open(invited, link);
  await expect(invited.getByText("goes to models of OpenAI for a second look")).toBeVisible();
  await invited.getByLabel("Name").fill("Dao Developer");
  await invited.getByLabel("Password").fill(password);
  await invited.getByRole("button", { name: /join/i }).click();
  await expect(invited.getByRole("heading", { name: "Acme", exact: true })).toBeVisible();
  await open(invited, "/p/shop/settings");
  await expect(ai(invited).getByLabel(CONSENT)).toBeChecked();
  await expect(ai(invited).getByLabel(CONSENT)).toBeDisabled();
  await visitor.close();

  await draft(page, "b.second");
  const secondText = improved(draftOf("Pay now"));
  await expect(editorOf(page).getByLabel("Translation", { exact: true })).toHaveValue(secondText);
  expect(reader.documents).toMatchObject([{ source: "Pay now", first_draft: draftOf("Pay now") }]);
  await editorOf(page).getByText("History").click();
  await expect(
    editorOf(page).getByText(`AI draft, by Olivia Owner (${SECOND_MODEL}) · To review`),
  ).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath("history.png") });

  reader.fail(true);
  await draft(page, "c.third");
  await expect(editorOf(page).getByLabel("Translation", { exact: true })).toHaveValue(
    draftOf("Log out"),
  );
  await editorOf(page).getByText("History").click();
  await expect(editorOf(page).getByText(/AI draft, by Olivia Owner \(claude-/)).toBeVisible();
  expect(reader.documents).toHaveLength(2);

  await open(page, "/p/shop/settings");
  await expect(ai(page)).toContainText(SECOND_MODEL);
  await ai(page).screenshot({ path: testInfo.outputPath("second-look.png") });
  await ai(page).getByLabel(CONSENT).click();
  await expect(ai(page).getByLabel(CONSENT)).not.toBeChecked();
  await draft(page, "a.first");
  await expect.poll(() => claude.calls.length).toBe(4);
  await expect(editorOf(page).getByRole("button", { name: "Draft with AI" })).toBeEnabled();
  expect(reader.documents).toHaveLength(2);
});
