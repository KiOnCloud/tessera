import { type Browser, expect, type Page } from "@playwright/test";

export const password = "correct horse battery";

export async function open(page: Page, path: string) {
  await page.goto(path, { waitUntil: "networkidle" });
}

export async function signedIn(browser: Browser, email: string) {
  const context = await browser.newContext();
  const page = await context.newPage();
  await open(page, "/sign-in");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByRole("heading", { name: "Acme" })).toBeVisible();
  return { context, page };
}
