import { expect, type Page, test } from "@playwright/test";
import { password } from "./helpers";
import { type OwnServer, startOwnServer } from "./own-server";

const SERVER_PORT = Number(process.env.E2E_PORT ?? 3100) + 98;
const PAGES = ["/", "/features", "/formats", "/vi", "/vi/features", "/vi/formats", "/docs"];
const MACHINE_FILES = ["/sitemap.xml", "/robots.txt", "/llms.txt", "/llms-full.txt", "/index.md"];

let server: OwnServer | undefined;
test.use({ baseURL: `http://localhost:${SERVER_PORT}` });
test.afterAll(() => server?.stop());

const isWiderThanScreen = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);

test("a visitor reads the pages in two languages, finds the docs and signs up", async ({
  page,
  request,
}, testInfo) => {
  test.setTimeout(120_000);
  const problems: string[] = [];
  page.on("pageerror", (error) => problems.push(error.message));
  page.on("response", (response) => {
    if (response.status() >= 400) problems.push(`${response.status()} ${response.url()}`);
  });
  server = await startOwnServer(SERVER_PORT, {
    FEATURES: "public-pages",
    SITE_LINKS: "Privacy=https://example.test/privacy",
  });

  await page.goto("/", { waitUntil: "networkidle" });
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    "Your app, in every language your users speak",
  );
  await expect(page.getByRole("link", { name: "Privacy" })).toBeVisible();
  await page.getByRole("link", { name: "Tiếng Việt" }).click();
  await expect(page).toHaveURL(/\/vi$/);
  await expect(page.locator("html")).toHaveAttribute("lang", "vi");
  await page.getByRole("link", { name: "Định dạng tệp", exact: true }).click();
  await expect(page.getByRole("heading", { name: "19 định dạng tệp" })).toBeVisible();
  await page.getByRole("link", { name: "Tài liệu" }).click();
  await page.getByRole("link", { name: "The tessera command" }).click();
  await expect(page).toHaveURL(/\/docs\/cli$/);
  await page.getByText("On this page").click();
  await page.getByRole("link", { name: "Log in", exact: true }).click();
  await expect(page).toHaveURL(/#log-in$/);
  await expect(page.getByRole("heading", { name: "Log in", exact: true })).toBeInViewport();

  for (const scheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme: scheme });
    for (const width of [1440, 390]) {
      await page.setViewportSize({ width, height: 900 });
      for (const path of [...PAGES, "/docs/cli", "/docs/api"]) {
        await page.goto(path, { waitUntil: "networkidle" });
        expect(await isWiderThanScreen(page), `${path} at ${width}`).toBe(false);
        const name = `${scheme}-${width}${path.replaceAll("/", "-")}.png`;
        await page.screenshot({ path: testInfo.outputPath(name) });
      }
    }
  }
  for (const path of MACHINE_FILES) expect((await request.get(path)).status(), path).toBe(200);

  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/", { waitUntil: "networkidle" });
  await page.getByRole("link", { name: "Create account" }).first().click();
  await page.waitForLoadState("networkidle");
  await page.getByLabel("Name").fill("Nam");
  await page.getByLabel("Email").fill("nam@newcomer.test");
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Create account" }).click();
  await page.getByLabel("Workspace name").fill("Newcomer");
  await page.getByRole("button", { name: "Create workspace" }).click();
  await expect(page.getByRole("heading", { name: "Newcomer" })).toBeVisible();
  await page.goto("/", { waitUntil: "networkidle" });
  await expect(page.getByRole("heading", { name: "Newcomer" })).toBeVisible();
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page.getByRole("heading", { name: "Sign in", level: 1 })).toBeVisible();
  await page.goto("/", { waitUntil: "networkidle" });
  await expect(page.getByRole("heading", { level: 1 })).toContainText("every language");
  expect(problems).toEqual([]);
});

test("a server without the flag has none of these pages, and its start page is the app", async ({
  page,
  request,
}) => {
  await server?.stop();
  server = await startOwnServer(SERVER_PORT, {});
  for (const path of [...PAGES.slice(1), ...MACHINE_FILES, "/docs/cli", "/docs/cli.md"]) {
    expect((await request.get(path)).status(), path).toBe(404);
  }
  await page.goto("/");
  await expect(page).toHaveURL(/\/sign-in/);
});
