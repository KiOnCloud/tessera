import { expect, type Page, test } from "@playwright/test";
import { open, signedIn } from "./helpers";

const PAGES = [
  ["projects", "/"],
  ["team", "/team"],
  ["account", "/account"],
  ["new-project", "/projects/new"],
  ["strings", "/p/demo/strings"],
  ["overview", "/p/demo/overview"],
  ["glossary", "/p/demo/glossary"],
  ["checks", "/p/demo/checks"],
  ["publishing", "/p/demo/publishing"],
  ["activity", "/p/demo/activity"],
  ["files", "/p/demo/files"],
  ["settings", "/p/demo/settings"],
] as const;
const PHONE = { width: 390, height: 844 };
const DESKTOP = { width: 1440, height: 900 };
const LONG_SCENARIO_MS = 180_000;

const background = (page: Page) =>
  page.evaluate(() => getComputedStyle(document.body).backgroundColor);
const sidewaysScroll = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
const themeSwitch = (page: Page) => page.getByRole("button", { name: "Dark theme" });

const LIGHT = "rgb(244, 241, 249)";
const DARK = "rgb(20, 17, 25)";

test("the interface follows the system theme until a person picks one, and remembers the pick", async ({
  browser,
}) => {
  const { page } = await signedIn(browser, "dev@acme.test", {
    viewport: DESKTOP,
    colorScheme: "light",
  });
  await open(page, "/p/demo/overview");
  await expect(themeSwitch(page)).toHaveAttribute("aria-pressed", "false");
  expect(await background(page)).toBe(LIGHT);

  await page.emulateMedia({ colorScheme: "dark" });
  await expect(themeSwitch(page)).toHaveAttribute("aria-pressed", "true");
  expect(await background(page)).toBe(DARK);

  await themeSwitch(page).click();
  await expect(themeSwitch(page)).toHaveAttribute("aria-pressed", "false");
  expect(await background(page)).toBe(LIGHT);

  await open(page, "/p/demo/strings");
  await expect(themeSwitch(page)).toHaveAttribute("aria-pressed", "false");
  expect(await background(page)).toBe(LIGHT);

  await themeSwitch(page).click();
  expect(await page.evaluate(() => localStorage.getItem("tessera-theme"))).toBeNull();
  expect(await background(page)).toBe(DARK);
});

for (const colorScheme of ["light", "dark"] as const) {
  test(`every page fits a desktop and a phone in the ${colorScheme} theme`, async ({
    browser,
  }, testInfo) => {
    test.setTimeout(LONG_SCENARIO_MS);
    const { page } = await signedIn(browser, "dev@acme.test", {
      colorScheme,
      reducedMotion: "reduce",
    });
    for (const [name, path] of PAGES) {
      for (const [device, viewport] of [
        ["desktop", DESKTOP],
        ["phone", PHONE],
      ] as const) {
        await page.setViewportSize(viewport);
        await open(page, path);
        await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
        expect(await sidewaysScroll(page), `${name} on a ${device}`).toBeLessThanOrEqual(0);
        await page.screenshot({
          path: testInfo.outputPath(`${name}-${device}.png`),
          fullPage: true,
        });
      }
    }
  });
}

test("a language card on the Overview leads to the strings that still need work", async ({
  browser,
}) => {
  const { page } = await signedIn(browser, "dev@acme.test", { viewport: DESKTOP });
  await open(page, "/p/demo/overview");
  const card = page.getByRole("listitem").filter({ hasText: "Tiếng Việt" });
  await card.getByRole("link").click();
  await expect(page).toHaveURL(/\/p\/demo\/strings\?.*langs=vi/);
  await expect(
    page.getByRole("group", { name: "Languages shown" }).getByRole("button", { pressed: true }),
  ).toHaveCount(1);
});

test("the sign-in page fits a phone and shows its greetings on a desktop only", async ({
  page,
}, testInfo) => {
  await page.setViewportSize(DESKTOP);
  await open(page, "/sign-in");
  await expect(page.locator(".auth-greetings")).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath("sign-in-desktop.png") });
  await page.setViewportSize(PHONE);
  await expect(page.locator(".auth-greetings")).toBeHidden();
  expect(await sidewaysScroll(page)).toBeLessThanOrEqual(0);
  await page.screenshot({ path: testInfo.outputPath("sign-in-phone.png") });
});
