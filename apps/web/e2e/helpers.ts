import { type Browser, type BrowserContextOptions, expect, type Page } from "@playwright/test";

export const password = "correct horse battery";

export async function open(page: Page, path: string) {
  await page.goto(path, { waitUntil: "networkidle" });
}

export async function signedIn(browser: Browser, email: string, options?: BrowserContextOptions) {
  const context = await browser.newContext(options);
  const page = await context.newPage();
  await open(page, "/sign-in");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByRole("heading", { name: "Acme" })).toBeVisible();
  return { context, page };
}

export async function createProject(page: Page, name: string, languages: string) {
  await open(page, "/projects/new");
  await page.getByLabel("Project name").fill(name);
  await page.getByLabel("Target languages").fill(languages);
  await page.getByRole("button", { name: "Create project" }).click();
  await expect(page.getByRole("heading", { name, level: 1 })).toBeVisible();
}

export async function importStrings(
  page: Page,
  slug: string,
  strings: Record<string, string>,
  into: { lang: string; status?: "approved"; namespace?: string } = { lang: "en" },
) {
  await open(page, `/p/${slug}/files`);
  await page.getByLabel("Language of this file").selectOption(into.lang);
  if (into.status !== undefined) await page.getByLabel("Import as").selectOption(into.status);
  if (into.namespace !== undefined) {
    await page.getByLabel("Namespace").first().fill(into.namespace);
  }
  await page.getByLabel("File", { exact: true }).setInputFiles({
    name: `${into.lang}.json`,
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify(strings, null, 2)),
  });
  await page.getByRole("button", { name: "Preview import" }).click();
  await page.getByRole("button", { name: "Apply import" }).click();
  await expect(page.getByRole("status")).toContainText(`Imported ${into.lang}.json`);
}

export const publicationOf = (page: Page, name: string) =>
  page.getByRole("listitem", { name, exact: true });

export async function addPublication(page: Page, slug: string, name: string): Promise<string> {
  await open(page, `/p/${slug}/publishing`);
  await page.getByRole("button", { name: "Add an address" }).click();
  await page.getByLabel("Name", { exact: true }).fill(name);
  await page.getByRole("button", { name: "Publish", exact: true }).click();
  const address = publicationOf(page, name).locator("code").first();
  await expect(address).toContainText("/live/");
  return address.innerText();
}

export async function approveLogin(page: Page, address: string, shown: string) {
  await open(page, address);
  await expect(page.getByLabel("Code", { exact: true })).toHaveValue(shown);
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page.getByText(`Its code is ${shown}.`)).toBeVisible();
  await page.getByRole("button", { name: "Approve" }).click();
  await expect(page.getByRole("heading", { name: "You are logged in" })).toBeVisible();
}
