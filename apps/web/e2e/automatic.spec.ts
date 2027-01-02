import { expect, type Page, test } from "@playwright/test";
import {
  type ClaudeStub,
  draftOf,
  MONTHLY_LIMIT,
  SEEN,
  startClaudeStub,
  TYPO,
} from "./claude-stub";
import { createProject, importStrings, open, signedIn } from "./helpers";

const onWorkers = process.env.E2E_TARGET === "workers";
const LONG_SCENARIO_MS = 300_000;
const WITHIN_TWO_MINUTES = { timeout: 120_000, intervals: [2000] };

const ai = (page: Page) => page.getByRole("region", { name: "AI drafts" });
const reading = (page: Page) => page.getByRole("region", { name: "Read with AI" });
const findings = (page: Page) => page.getByRole("region", { name: "Findings", exact: true });
const tile = (page: Page, key: string) =>
  page.getByRole("button", { name: new RegExp(`^${key.replace(".", "\\.")}, Tiếng Việt, `) });
const proofreadings = (claude: ClaudeStub) =>
  claude.calls.filter(({ document }) => "passages" in document);

test.skip(onWorkers, "the stand-in Claude server is wired through the Node server's settings");

let claude: ClaudeStub;
test.beforeAll(async () => {
  claude = await startClaudeStub();
});
test.afterAll(async () => {
  await claude.stop();
});

test("a project drafts its new texts by itself, AI reads translations after a confirmation, and both stop at the monthly limit", async ({
  browser,
}, testInfo) => {
  test.setTimeout(LONG_SCENARIO_MS);
  const { page, context } = await signedIn(browser, "dev@acme.test", {
    viewport: { width: 1440, height: 1000 },
  });
  await open(page, "/workspaces/new");
  await page.getByLabel("Workspace name").fill("Automatic");
  await page.getByRole("button", { name: "Create workspace" }).click();
  await expect(page.getByRole("heading", { name: "Automatic" })).toBeVisible();
  await createProject(page, "Shop", "vi");
  await importStrings(page, "shop", {
    "cart.title": "Your cart",
    "home.title": "Home",
    "note.stubborn": "A stubborn line for {{name}}",
  });
  await importStrings(page, "shop", { "cart.title": `Giỏ ${TYPO.wrong}` }, { lang: "vi" });

  await open(page, "/p/shop/settings");
  const switched = ai(page).getByLabel("Draft new texts automatically");
  await expect(switched).not.toBeChecked();
  expect(claude.calls).toHaveLength(0);
  await switched.click();
  await expect(switched).toBeChecked();
  await expect(async () => {
    await open(page, "/p/shop/strings");
    await expect(tile(page, "home.title")).toHaveAccessibleName(
      `home.title, Tiếng Việt, AI draft: ${draftOf("Home")}`,
      { timeout: 1000 },
    );
  }).toPass(WITHIN_TWO_MINUTES);
  await expect(tile(page, "cart.title")).toHaveAccessibleName(/Giỏ hangf/);
  await expect.poll(() => claude.calls.length).toBe(3);

  await open(page, "/p/shop/settings");
  await expect(ai(page)).toContainText("1 translation was not drafted");
  await expect(ai(page)).toContainText(`2 of ${MONTHLY_LIMIT} AI drafts and readings`);
  await ai(page).screenshot({ path: testInfo.outputPath("automatic-drafts.png") });

  await page.getByRole("link", { name: "Checks" }).click();
  await reading(page).getByRole("button", { name: "Read 2 translations…" }).click();
  await expect(reading(page)).toContainText("AI will read 2 translations.");
  await reading(page).getByRole("button", { name: "Cancel" }).click();
  expect(proofreadings(claude)).toHaveLength(0);
  await reading(page).getByRole("button", { name: "Read 2 translations…" }).click();
  await page.screenshot({ path: testInfo.outputPath("read-with-ai.png"), fullPage: true });
  await reading(page).getByRole("button", { name: "Read them now" }).click();
  await expect(reading(page)).toContainText("2 translations were read. 1 mistake found.");
  await expect(reading(page)).toContainText("AI has read every translation here");
  expect(proofreadings(claude)).toHaveLength(1);

  const mistake = findings(page).getByRole("row", { name: /^cart\.title.*Spelling/ });
  await expect(mistake).toContainText(`"${TYPO.wrong}" should be "${TYPO.right}"`);
  await page.screenshot({ path: testInfo.outputPath("mistake-found.png"), fullPage: true });
  await mistake.getByRole("button", { name: /^Fix cart\.title/ }).click();
  await expect(mistake).toHaveCount(0);
  await open(page, "/p/shop/checks");
  await expect(reading(page).getByRole("button", { name: "Read 1 translation…" })).toBeVisible();

  const more = { "a.one": "One", "a.two": "Two", "a.three": "Three", "a.four": "Four" };
  await importStrings(page, "shop", {
    "cart.title": "Your cart",
    "home.title": "Home",
    "note.stubborn": "A stubborn line for {{name}}",
    ...more,
  });
  await expect(async () => {
    await open(page, "/p/shop/settings");
    await expect(ai(page)).toContainText("The monthly limit stopped the automatic drafts.", {
      timeout: 1000,
    });
  }).toPass(WITHIN_TWO_MINUTES);
  await expect(ai(page)).toContainText(`${MONTHLY_LIMIT} of ${MONTHLY_LIMIT}`);
  await open(page, "/p/shop/strings");
  await expect(
    page.getByRole("group", { name: "Filter by status" }).getByRole("button", { name: /^Missing/ }),
  ).toContainText("2");

  const asked = claude.calls.length;
  await open(page, "/p/shop/checks");
  await reading(page)
    .getByRole("button", { name: /^Read \d translations…/ })
    .click();
  await reading(page).getByRole("button", { name: "Read them now" }).click();
  await expect(reading(page).getByRole("alert")).toContainText(
    `This workspace has used all ${MONTHLY_LIMIT} AI drafts and readings for this month.`,
  );
  expect(claude.calls).toHaveLength(asked);

  await open(page, "/team");
  await page.getByRole("button", { name: "Delete workspace…" }).click();
  const confirm = page.getByRole("dialog");
  await confirm.getByLabel("Workspace name").fill("Automatic");
  await confirm.getByRole("button", { name: "Delete workspace" }).click();
  await expect(page.getByRole("heading", { name: "Automatic" })).toHaveCount(0);
  await context.close();
});

test("AI sees a screenshot only after a manager allows it, and its note helps people and drafts", async ({
  browser,
}, testInfo) => {
  test.setTimeout(LONG_SCENARIO_MS);
  const { page, context } = await signedIn(browser, "dev@acme.test", {
    viewport: { width: 1440, height: 1000 },
  });
  await open(page, "/workspaces/new");
  await page.getByLabel("Workspace name").fill("Seeing");
  await page.getByRole("button", { name: "Create workspace" }).click();
  await expect(page.getByRole("heading", { name: "Seeing" })).toBeVisible();
  await createProject(page, "Till", "vi");
  await importStrings(page, "till", { "pay.now": "Pay" });
  const asked = claude.calls.length;

  await open(page, "/p/till/strings");
  await tile(page, "pay.now").click();
  const editor = page.getByRole("complementary", { name: "Translation editor" });
  await editor.getByLabel("Add screenshot").setInputFiles({
    name: "till.png",
    mimeType: "image/png",
    buffer: await page.screenshot(),
  });
  await expect(editor.getByRole("img", { name: "Screenshot till.png" })).toBeVisible();

  await open(page, "/p/till/settings");
  const shows = ai(page).getByLabel("Show screenshots to AI");
  await expect(shows).not.toBeChecked();
  expect(claude.calls).toHaveLength(asked);
  await shows.click();
  await expect(shows).toBeChecked();
  await ai(page).screenshot({ path: testInfo.outputPath("screenshots-to-ai.png") });

  await expect(async () => {
    await open(page, "/p/till/strings");
    await tile(page, "pay.now").click();
    await expect(editor.getByText(SEEN)).toBeVisible({ timeout: 1000 });
  }).toPass(WITHIN_TWO_MINUTES);
  await page.screenshot({
    path: testInfo.outputPath("described-screenshot.png"),
    animations: "disabled",
  });
  expect(claude.calls.filter(({ seesPicture }) => seesPicture)).toHaveLength(1);

  await editor.getByRole("button", { name: "Draft with AI" }).click();
  await expect(editor.getByLabel("Translation", { exact: true })).toHaveValue(draftOf("Pay"));
  expect(claude.calls.at(-1)?.document).toMatchObject({ source: "Pay", on_screen: [SEEN] });

  await open(page, "/team");
  await page.getByRole("button", { name: "Delete workspace…" }).click();
  const confirm = page.getByRole("dialog");
  await confirm.getByLabel("Workspace name").fill("Seeing");
  await confirm.getByRole("button", { name: "Delete workspace" }).click();
  await expect(page.getByRole("heading", { name: "Seeing" })).toHaveCount(0);
  await context.close();
});
