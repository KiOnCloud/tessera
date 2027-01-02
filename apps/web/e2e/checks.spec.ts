import { expect, type Page, test } from "@playwright/test";
import { createProject, importStrings, open, signedIn } from "./helpers";

const LONG_SCENARIO_MS = 120_000;
const findings = (page: Page) => page.getByRole("region", { name: "Findings", exact: true });
const ignored = (page: Page) => page.getByRole("region", { name: "Ignored findings" });
const levels = (page: Page) => page.getByRole("region", { name: "What to check" });
const found = (page: Page, name: RegExp) => findings(page).getByRole("row", { name });

test("findings are listed, fixed with one click, ignored, and blocked by the levels of the project", async ({
  browser,
}, testInfo) => {
  test.setTimeout(LONG_SCENARIO_MS);
  const { page, context } = await signedIn(browser, "dev@acme.test", {
    viewport: { width: 1440, height: 1000 },
  });
  await createProject(page, "Quality", "vi");
  await importStrings(page, "quality", {
    "a.save": "Save changes",
    "b.pay": "Pay 5 now",
    "c.read": "Read <b>this</b>",
    "d.fine": "Fine",
  });
  await importStrings(
    page,
    "quality",
    {
      "a.save": "Lưu  thay đổi",
      "b.pay": "Trả ngay",
      "c.read": "Đọc <b>này",
      "d.fine": "Tốt",
    },
    { lang: "vi", status: "approved" },
  );

  await page.getByRole("link", { name: "Checks" }).click();
  await expect(findings(page).getByRole("status")).toContainText("in 4 translations checked.");
  await expect(found(page, /^a\.save/)).toContainText("Approved");
  await expect(found(page, /^c\.read.*Error/)).toContainText("To review");
  await expect(found(page, /^d\.fine/)).toHaveCount(0);
  await page.screenshot({ path: testInfo.outputPath("checks-page.png"), fullPage: true });

  await findings(page).getByLabel("Check", { exact: true }).selectOption("spacing");
  await expect(findings(page).getByRole("status").first()).toContainText("1 finding in 4");
  await findings(page).getByRole("button", { name: "Fix all 1" }).click();
  await expect(findings(page).getByText("1 translation corrected.")).toBeVisible();
  await expect(found(page, /^a\.save/)).toHaveCount(0);
  await findings(page).getByRole("button", { name: "Undo" }).click();
  await expect(found(page, /^a\.save/)).toHaveCount(1);
  await found(page, /^a\.save/)
    .getByRole("button", { name: /^Fix a\.save/ })
    .click();
  await expect(found(page, /^a\.save/)).toHaveCount(0);

  await findings(page).getByLabel("Check", { exact: true }).selectOption("numbers");
  await found(page, /^b\.pay/)
    .getByRole("button", { name: /^Ignore b\.pay/ })
    .click();
  await expect(found(page, /^b\.pay/)).toHaveCount(0);
  const entry = ignored(page).getByRole("row", { name: /^b\.pay/ });
  await expect(entry).toContainText("Dao Developer");
  await entry.getByRole("button", { name: "Report b.pay in Tiếng Việt again" }).click();
  await expect(found(page, /^b\.pay/)).toContainText("Warning");

  await levels(page).getByLabel("Level of Numbers").selectOption("error");
  await expect(levels(page).getByLabel("Level of Numbers")).toHaveValue("error");
  await expect(levels(page).getByLabel("Level of Numbers")).toBeEnabled();
  await open(page, "/p/quality/checks");
  await expect(found(page, /^b\.pay.*Error/)).toContainText("Approved");

  await found(page, /^b\.pay/)
    .getByRole("link", { name: "b.pay" })
    .click();
  const editor = page.getByRole("complementary", { name: "Translation editor" });
  const text = editor.getByLabel("Translation", { exact: true });
  await text.fill("Trả luôn nhé");
  await expect(editor.getByRole("button", { name: /^Approve/ })).toBeDisabled();
  await text.fill("Trả 5  ngay");
  await editor.getByRole("button", { name: /^Fix: / }).click();
  await expect(text).toHaveValue("Trả 5 ngay");
  await page.screenshot({ path: testInfo.outputPath("editor-checks.png") });
  await editor.getByRole("button", { name: /^Approve/ }).click();

  await open(page, "/p/quality/checks");
  await levels(page).getByLabel("Applies to").selectOption("vi");
  await expect(levels(page).getByLabel("Level of Numbers").getByRole("option").first()).toHaveText(
    "Error (as in the project)",
  );
  await levels(page).getByLabel("Level of Broken tags").selectOption("off");
  await expect(levels(page).getByLabel("Level of Broken tags")).toBeEnabled();
  await open(page, "/p/quality/checks");
  await expect(found(page, /^c\.read.*Error/)).toHaveCount(0);
  await context.close();
});

test("a translator ignores a warning in the Editor but not an error, and sets no level", async ({
  browser,
}) => {
  test.setTimeout(LONG_SCENARIO_MS);
  const developer = await signedIn(browser, "dev@acme.test");
  await createProject(developer.page, "Quality two", "vi, ja");
  await importStrings(developer.page, "quality-two", {
    "b.pay": "Pay 5 now",
    "c.read": "Read <b>this</b>",
  });
  await importStrings(
    developer.page,
    "quality-two",
    { "b.pay": "Trả ngay", "c.read": "Đọc <b>này" },
    { lang: "vi" },
  );
  await developer.context.close();

  const { page, context } = await signedIn(browser, "linh@acme.test");
  await open(page, "/p/quality-two/checks");
  await expect(levels(page)).toHaveCount(0);
  await expect(found(page, /^c\.read.*Error/)).toBeVisible();
  await expect(found(page, /^c\.read.*Error/).getByRole("button", { name: /^Ignore/ })).toHaveCount(
    0,
  );
  await found(page, /^b\.pay/)
    .getByRole("link", { name: "b.pay" })
    .click();
  const editor = page.getByRole("complementary", { name: "Translation editor" });
  const ignore = editor.getByRole("button", { name: /^Ignore: .*5/ });
  await ignore.click();
  await expect(ignore).toHaveCount(0);
  await open(page, "/p/quality-two/checks");
  await expect(found(page, /^b\.pay/)).toHaveCount(0);
  await expect(ignored(page).getByRole("row", { name: /^b\.pay/ })).toBeVisible();
  await context.close();
});
