import { expect, type Page, test } from "@playwright/test";
import { createProject, importStrings, open, password } from "./helpers";

const chooser = (page: Page) => page.locator(".language-select select");

async function choose(page: Page, locale: "en" | "vi") {
  await chooser(page).selectOption(locale);
  await expect(page.locator("html")).toHaveAttribute("lang", locale);
}

async function expectToFit(page: Page) {
  const sideways = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(sideways, page.url()).toBeLessThanOrEqual(0);
}

test("a visitor reads the sign-in page in the language the browser asks for", async ({
  browser,
}) => {
  const context = await browser.newContext({ locale: "vi-VN" });
  const page = await context.newPage();
  await open(page, "/sign-in");
  await expect(page.locator("html")).toHaveAttribute("lang", "vi");
  await expect(page.getByRole("button", { name: "Đăng nhập" })).toBeVisible();
  await context.close();
});

test("a person reads the whole app in Vietnamese and goes back to English", async ({
  browser,
}, testInfo) => {
  test.setTimeout(180_000);
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();
  const warnings: string[] = [];
  page.on("console", (message) => {
    if (/hydrat|did not match/i.test(message.text())) warnings.push(message.text());
  });

  await open(page, "/sign-in");
  await expect(page.getByRole("button", { name: "Sign in" })).toBeVisible();
  await choose(page, "vi");
  await expect(page.getByRole("button", { name: "Đăng nhập" })).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath("sign-in-vi.png") });

  await page.getByLabel("Email").fill("dev@acme.test");
  await page.getByLabel("Mật khẩu").fill("not the password");
  await page.getByRole("button", { name: "Đăng nhập" }).click();
  await expect(page.getByText("Email hoặc mật khẩu không đúng")).toBeVisible();
  await page.getByLabel("Mật khẩu").fill(password);
  await page.getByRole("button", { name: "Đăng nhập" }).click();
  await expect(page.getByRole("heading", { name: "Acme" })).toBeVisible();
  await expect(page.getByText("với vai trò lập trình viên")).toBeVisible();

  await page.reload({ waitUntil: "networkidle" });
  await expect(page.locator("html")).toHaveAttribute("lang", "vi");
  await expect(page.getByRole("link", { name: "Dự án mới" })).toBeVisible();

  await choose(page, "en");
  await createProject(page, "Two languages", "vi, ja");
  await importStrings(page, "two-languages", {
    "cart.items": "{count} items in your cart",
    "home.title": "Welcome back",
  });
  await importStrings(
    page,
    "two-languages",
    { "home.title": "Chào mừng bạn trở lại" },
    { lang: "vi", status: "approved" },
  );
  await choose(page, "vi");

  await open(page, "/p/two-languages/strings");
  await expect(page.getByRole("heading", { name: /Đã duyệt 1 trên 4 bản dịch/ })).toBeVisible();
  await page.getByText("Chào mừng bạn trở lại").click();
  await expect(page.getByRole("button", { name: "Lưu nháp" })).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath("board-vi.png"), animations: "disabled" });

  await page.getByRole("button", { name: "Key mới" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Tên key").fill("home.title");
  await dialog.getByLabel("Văn bản nguồn").fill("Again");
  await dialog.getByRole("button", { name: "Thêm key" }).click();
  await expect(dialog.getByText("Key home.title đã có trong dự án này.")).toBeVisible();

  await open(page, "/p/two-languages/settings");
  await page.getByLabel("Mã ngôn ngữ").fill("not a code");
  await page.getByRole("button", { name: "Thêm ngôn ngữ" }).click();
  await expect(page.getByText('"not a code" không phải là mã ngôn ngữ.')).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath("settings-vi.png"), fullPage: true });

  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 900 });
    for (const path of [
      "/",
      "/team",
      "/projects/new",
      "/p/two-languages/overview",
      "/p/two-languages/strings",
      "/p/two-languages/glossary",
      "/p/two-languages/files",
      "/p/two-languages/checks",
      "/p/two-languages/activity",
      "/p/two-languages/settings",
    ]) {
      await open(page, path);
      await expectToFit(page);
      const name = `${path.split("/").at(-1) || "home"}-vi-${width}.png`;
      await page.screenshot({ path: testInfo.outputPath(name), fullPage: true });
    }
  }

  await choose(page, "en");
  await expect(page.getByRole("heading", { name: "Target languages" })).toBeVisible();
  await page.reload({ waitUntil: "networkidle" });
  await expect(page.locator("html")).toHaveAttribute("lang", "en");
  await expect(page.getByRole("heading", { name: "Target languages" })).toBeVisible();
  expect(warnings).toEqual([]);
  await context.close();
});
