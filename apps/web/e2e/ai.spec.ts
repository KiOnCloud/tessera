import { expect, type Page, test } from "@playwright/test";
import {
  CLAUDE_STUB_KEY,
  type ClaudeStub,
  draftOf,
  MONTHLY_LIMIT,
  STUBBORN_REPLY,
  startClaudeStub,
} from "./claude-stub";
import { open, signedIn } from "./helpers";

const onWorkers = process.env.E2E_TARGET === "workers";
const LONG_SCENARIO_MS = 120_000;
const KEYS = [
  ["home.welcome", "Welcome back, {{name}}"],
  ["home.orders", "You have {{count}} open orders"],
  ["home.search", "Search the menu"],
  ["home.offer", "Free delivery until {{date}}"],
  ["home.help", "Ask {{agent}} for help"],
] as const;
const STUBBORN = ["note.stubborn", "A stubborn line for {{name}}"] as const;
const NOT_SAVED = "The AI draft was not saved. Missing {{name}}.";

const tile = (page: Page, key: string) =>
  page.getByRole("button", { name: new RegExp(`^${key.replace(".", "\\.")}, Tiếng Việt, `) });
const editorOf = (page: Page) => page.getByRole("complementary", { name: "Translation editor" });
const filters = (page: Page) => page.getByRole("group", { name: "Filter by status" });
const aiSection = (page: Page) => page.getByRole("region", { name: "AI drafts" });

async function addKey(page: Page, name: string, sourceText: string) {
  await page.getByRole("button", { name: "New key" }).click();
  const dialog = page.getByRole("dialog", { name: "New key" });
  await dialog.getByLabel("Key name").fill(name);
  await dialog.getByLabel("Source text").fill(sourceText);
  await dialog.getByRole("button", { name: "Add key" }).click();
  await expect(dialog).toHaveCount(0);
}

test.describe("with a Claude API key on the server", () => {
  test.skip(onWorkers, "the stand-in Claude server is wired through the Node server's settings");

  let claude: ClaudeStub;
  test.beforeAll(async () => {
    claude = await startClaudeStub();
  });
  test.afterAll(async () => {
    await claude.stop();
  });

  test("a developer drafts the missing tiles with AI, approves one, and is stopped at the monthly limit", async ({
    browser,
  }, testInfo) => {
    test.setTimeout(LONG_SCENARIO_MS);
    const developer = await signedIn(browser, "dev@acme.test", {
      viewport: { width: 1440, height: 900 },
    });
    const page = developer.page;

    await open(page, "/projects/new");
    await page.getByLabel("Project name").fill("Drafts");
    await page.getByLabel("Target languages").fill("vi");
    await page.getByRole("button", { name: "Create project" }).click();
    await expect(page).toHaveURL(/\/p\/drafts\/settings$/);
    await expect(aiSection(page)).toContainText("claude-sonnet-5-6");
    await expect(aiSection(page)).toContainText(`0 of ${MONTHLY_LIMIT} AI drafts`);
    await expect(aiSection(page)).toContainText("to the Claude API");
    await expect(aiSection(page)).not.toContainText("second look");

    await page.getByRole("link", { name: "Strings" }).click();
    await expect(page.getByRole("button", { name: /with AI/ })).toHaveCount(0);
    for (const [name, source] of KEYS) await addKey(page, name, source);

    await page.getByRole("button", { name: "Draft 5 missing with AI" }).click();
    for (const [name, source] of KEYS) {
      await expect(tile(page, name)).toHaveAccessibleName(
        `${name}, Tiếng Việt, AI draft: ${draftOf(source)}`,
      );
    }
    await expect(page.getByText("5 AI drafts added for review.")).toBeVisible();
    await expect(filters(page).getByRole("button", { name: /^To review/ })).toContainText("5");
    await expect(filters(page).getByRole("button", { name: /^Missing/ })).toContainText("0");
    await expect(page.getByRole("button", { name: /with AI/ })).toHaveCount(0);
    expect(claude.calls).toHaveLength(5);
    expect(claude.peak()).toBeGreaterThan(1);
    expect(claude.peak()).toBeLessThanOrEqual(3);
    expect(claude.calls.map((call) => call.path)).toEqual(Array(5).fill("/v1/messages"));
    expect(claude.calls.map((call) => call.authorization)).toEqual(
      Array(5).fill(`Bearer ${CLAUDE_STUB_KEY}`),
    );
    expect(await page.content()).not.toContain(CLAUDE_STUB_KEY);
    await page.screenshot({ path: testInfo.outputPath("ai-drafts.png"), fullPage: true });

    await tile(page, "home.help").click();
    const editor = editorOf(page);
    await expect(editor.getByText("AI draft, waiting for a reviewer.")).toBeVisible();
    await expect(editor.getByRole("button", { name: "Draft with AI" })).toBeEnabled();
    await editor.getByText("History").click();
    await expect(
      editor.getByText(/AI draft, by Dao Developer \(claude-sonnet-5-6\) · To review/),
    ).toBeVisible();
    await editor.getByRole("button", { name: /^Approve/ }).click();
    await expect(tile(page, "home.help")).toHaveAccessibleName(/Approved: /);
    await tile(page, "home.help").click();
    await expect(editor.getByText("Approved by Dao Developer.")).toBeVisible();
    await expect(editor.getByRole("button", { name: "Draft with AI" })).toHaveCount(0);
    await page.keyboard.press("Escape");
    await expect(editor).toBeHidden();

    await addKey(page, STUBBORN[0], STUBBORN[1]);
    await page.getByRole("button", { name: "Draft 1 missing with AI" }).click();
    await expect(tile(page, STUBBORN[0])).toHaveAccessibleName(
      `${STUBBORN[0]}, Tiếng Việt, Missing: ${NOT_SAVED}`,
    );
    await expect(page.getByText("1 tile was not drafted; each one says why.")).toBeVisible();
    expect(claude.calls).toHaveLength(7);
    expect(claude.calls[6]?.document.previous_attempt).toMatchObject({ text: STUBBORN_REPLY });

    await tile(page, STUBBORN[0]).click();
    await expect(editor.getByText("Not translated yet.")).toBeVisible();
    await editor.getByRole("button", { name: "Draft with AI" }).click();
    await expect.poll(() => claude.calls.length).toBe(9);
    await expect(editor.getByRole("alert")).toHaveText(NOT_SAVED);
    await expect(editor.getByRole("button", { name: "Draft with AI" })).toBeDisabled();
    await expect(
      editor.getByText("This workspace has used all its AI drafts and readings for this month."),
    ).toBeVisible();
    await expect(page.getByRole("button", { name: "Draft with AI" }).first()).toBeDisabled();
    await expect(
      page.getByText(
        `This workspace has used all ${MONTHLY_LIMIT} AI drafts and readings for this month.`,
      ),
    ).toBeVisible();

    await editor.getByLabel("Translation").fill("Một dòng cho {{name}}");
    await editor.getByRole("button", { name: "Save draft" }).click();
    await expect(tile(page, STUBBORN[0])).toHaveAccessibleName(/Edited · Dao: Một dòng cho/);

    await open(page, "/p/drafts/settings");
    await expect(aiSection(page)).toContainText(`${MONTHLY_LIMIT} of ${MONTHLY_LIMIT} AI drafts`);
    await expect(aiSection(page)).toContainText("reached its monthly limit");
    expect(await page.content()).not.toContain(CLAUDE_STUB_KEY);
    expect(claude.calls).toHaveLength(9);
    await developer.context.close();
  });
});

test("without a Claude API key the AI buttons are absent and Settings says why", async ({
  browser,
}) => {
  test.skip(!onWorkers, "the Node server of this run has a key");
  const developer = await signedIn(browser, "dev@acme.test");
  const page = developer.page;
  await open(page, "/p/demo/settings");
  const off = aiSection(page).getByText(
    "AI drafting is off because this server has no Claude API key",
  );
  test.skip(!(await off.isVisible()), "this Workers preview has a key of its own");

  await expect(aiSection(page)).toContainText("ANTHROPIC_API_KEY");
  await expect(aiSection(page).getByLabel("Draft new texts automatically")).toBeDisabled();
  await open(page, "/p/demo/checks");
  await expect(page.getByRole("region", { name: "Findings", exact: true })).toBeVisible();
  await expect(page.getByRole("region", { name: "Read with AI" })).toHaveCount(0);
  await open(page, "/p/demo/strings");
  await expect(page.getByRole("button", { name: "New key" })).toBeVisible();
  await expect(page.getByRole("button", { name: /with AI/ })).toHaveCount(0);
  await page.getByRole("button", { name: /^checkout\.pay, 日本語, / }).click();
  await expect(editorOf(page).getByRole("button", { name: "Save draft" })).toBeVisible();
  await expect(editorOf(page).getByRole("button", { name: /with AI/ })).toHaveCount(0);
  await developer.context.close();
});
