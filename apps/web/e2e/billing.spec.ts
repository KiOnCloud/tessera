import { type Browser, expect, type Page, test } from "@playwright/test";
import { PACKS, PLANS, PRODUCTS } from "../test/billing-catalogue";
import { POLAR_SECRET, POLAR_TOKEN } from "../test/stand-in-polar";
import { createProject, importStrings, open, password } from "./helpers";
import { type OwnServer, startOwnServer } from "./own-server";
import { startPolarServer } from "./polar-server";

const SERVER_PORT = Number(process.env.E2E_PORT ?? 3100) + 89;
const POLAR_PORT = SERVER_PORT + 1;
const SERVER_URL = `http://localhost:${SERVER_PORT}`;
const COUNTED_WITHIN_MS = 90_000;
const LONG_SCENARIO_MS = 240_000;
const BILLING_ROWS = `select (select count(*) from workspace_plan) + (select count(*) from word_count)
  + (select count(*) from credit_grant) + (select count(*) from billing_event)`;
const BILLING = {
  FEATURES: "billing,public-pages",
  BILLING_PLANS: JSON.stringify(PLANS),
  BILLING_CREDIT_PACKS: JSON.stringify(PACKS),
  POLAR_ACCESS_TOKEN: POLAR_TOKEN,
  POLAR_WEBHOOK_SECRET: POLAR_SECRET,
  POLAR_API_URL: `http://localhost:${POLAR_PORT}`,
};

let server: OwnServer | undefined;
let polar: Awaited<ReturnType<typeof startPolarServer>>;

test.use({ baseURL: SERVER_URL });
test.beforeAll(async () => {
  polar = await startPolarServer(POLAR_PORT, PRODUCTS, `${SERVER_URL}/api/polar`);
});
test.afterEach(async () => {
  await server?.stop();
  server = undefined;
});
test.afterAll(() => polar.stop());

async function signUp(page: Page, name: string, workspace: string) {
  await open(page, "/sign-up");
  await page.getByLabel("Name").fill(name);
  await page.getByLabel("Email").fill(`${name.toLowerCase()}@billing.test`);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Create account" }).click();
  await page.getByLabel("Workspace name").fill(workspace);
  await page.getByRole("button", { name: "Create workspace" }).click();
  await expect(page.getByRole("heading", { name: workspace })).toBeVisible();
}

const usage = (page: Page) => page.getByRole("region", { name: /^Your plan:/ });
const payment = (page: Page) => page.getByRole("region", { name: "Payment" });
const plans = (page: Page) => page.getByRole("region", { name: "Plans" });
const alert = (page: Page) => page.getByRole("alert").filter({ hasText: /./ });

async function choose(page: Page, plan: string, action: string, seats?: number) {
  await plans(page)
    .getByRole("button", { name: new RegExp(`^Choose ${plan}`) })
    .click();
  const dialog = page.getByRole("dialog");
  if (seats !== undefined) await dialog.getByLabel("People").fill(String(seats));
  await dialog.getByRole("button", { name: action }).click();
}

async function addKey(page: Page, name: string, text: string) {
  await open(page, "/p/shop/strings");
  await page.getByRole("button", { name: "New key" }).click();
  const dialog = page.getByRole("dialog", { name: "New key" });
  await dialog.getByLabel("Key name").fill(name);
  await dialog.getByLabel("Source text").fill(text);
  await dialog.getByRole("button", { name: "Add key" }).click();
}

async function onDarkPhone(browser: Browser, page: Page, run: (page: Page) => Promise<void>) {
  const context = await browser.newContext({
    storageState: await page.context().storageState(),
    viewport: { width: 390, height: 844 },
    colorScheme: "dark",
  });
  await run(await context.newPage());
  await context.close();
}

test("without billing nothing is counted, and turning it on counts what is there", async ({
  page,
}, testInfo) => {
  test.setTimeout(LONG_SCENARIO_MS);
  const own = await startOwnServer(SERVER_PORT, { FEATURES: "public-pages" });
  server = own;
  await signUp(page, "Mai", "Acme");
  await createProject(page, "Shop", "vi, de");
  await importStrings(page, "shop", { pay: "Pay your bill", save: "Save all changes" });
  await expect(page.getByRole("link", { name: "Plan", exact: true })).toBeHidden();
  expect((await page.goto("/pricing"))?.status()).toBe(404);
  expect((await page.request.post("/api/polar")).status()).toBe(404);
  expect(await own.ask(BILLING_ROWS)).toBe(0);
  await own.restart(undefined, BILLING);
  await expect(async () => {
    await open(page, "/plan");
    await expect(usage(page)).toContainText("6 of 10", { timeout: 500 });
  }).toPass({ timeout: COUNTED_WITHIN_MS });

  await own.restart(async (database) => {
    await database.execute("update workspace_plan set counted_at = null, words = 0");
    await database.execute(
      `update job set run_at = ${Date.now() + 3_600_000} where kind like 'billing.%'`,
    );
  });
  await open(page, "/plan");
  await expect(usage(page)).toContainText("Counting…");
  await page.screenshot({ path: testInfo.outputPath("counting.png"), fullPage: true });
});

test("a workspace grows, pays, and goes back without losing anything", async ({
  page,
  browser,
}, testInfo) => {
  test.setTimeout(LONG_SCENARIO_MS);
  const own = await startOwnServer(SERVER_PORT, BILLING);
  server = own;
  const picture = (name: string) => ({ path: testInfo.outputPath(name), fullPage: true });

  await signUp(page, "Linh", "Acme");
  await createProject(page, "Shop", "vi, de");
  await importStrings(page, "shop", { pay: "Pay your bill", save: "Save all changes" });
  await page.getByRole("link", { name: "Plan", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Plan", level: 1 })).toBeVisible();
  await expect(usage(page)).toContainText("6 of 10");
  await expect(usage(page)).toContainText("1 of 2");
  await expect(plans(page)).toContainText("$19 a month");
  await expect(plans(page)).toContainText("$8.50 for each person a month");
  await page.screenshot(picture("free-plan.png"));

  await addKey(page, "long", "This text has more words than fit");
  await expect(alert(page)).toContainText("past the 10 words of your plan (6 are used)");
  await page.screenshot(picture("over-the-plan.png"));
  await addKey(page, "short", "Two words");
  await expect(page.getByText("Two words").first()).toBeVisible();

  await open(page, "/plan");
  await expect(usage(page)).toContainText("8 of 10");
  await choose(page, "Pro, \\$19 a month", "Go to payment");
  await expect(page.getByRole("heading", { name: "Stand-in checkout" })).toBeVisible();
  await page.getByRole("button", { name: "Pay" }).click();
  await expect(page.getByRole("heading", { name: "Your plan: Pro" })).toBeVisible();
  await expect(page.getByText("Thank you.")).toBeVisible();
  await expect(usage(page)).toContainText("8 of 100");
  await expect(payment(page)).toContainText("You pay for this plan.");
  await page.screenshot(picture("paid-plan.png"));
  await onDarkPhone(browser, page, async (phone) => {
    await open(phone, "/plan");
    await phone.locator(".language-select select").selectOption("vi");
    await expect(phone.getByRole("heading", { name: "Gói hiện tại: Pro" })).toBeVisible();
    await phone.screenshot(picture("paid-plan-phone-dark.png"));
    const sideways = await phone.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth,
    );
    expect(sideways).toBeLessThanOrEqual(0);
    await phone.locator(".language-select select").selectOption("en");
    await expect(phone.getByRole("heading", { name: "Your plan: Pro" })).toBeVisible();
  });
  await addKey(page, "long", "This text has more words than fit");
  await expect(page.getByText("This text has more words than fit").first()).toBeVisible();

  polar.state.isSilent = true;
  await open(page, "/plan");
  await page.getByRole("button", { name: "Buy 10 AI credits" }).click();
  await page.getByRole("button", { name: "Pay" }).click();
  await expect(usage(page)).toContainText("10 bought credits left");
  polar.state.isSilent = false;

  await open(page, "/plan");
  polar.polar.state.declinesCards = true;
  await choose(page, "Team", "Change the plan");
  await expect(alert(page)).toContainText("The card could not be charged");
  polar.polar.state.declinesCards = false;
  await page.getByRole("dialog").getByRole("button", { name: "Change the plan" }).click();
  await expect(page.getByRole("heading", { name: "Your plan: Team" })).toBeVisible();
  await expect(usage(page)).toContainText("1 of 1");

  await open(page, "/team");
  await page.getByRole("button", { name: "Invite member" }).click();
  const invitation = page.getByRole("dialog", { name: "Invite a member" });
  await invitation.getByLabel("Email").fill("nam@billing.test");
  await invitation.getByRole("button", { name: "Create invitation" }).click();
  await expect(alert(page)).toContainText("Your plan has room for 1 person");
  await open(page, "/plan");
  await payment(page).getByRole("button", { name: "Change the number of people" }).click();
  await page.getByRole("dialog").getByLabel("People").fill("3");
  await page.getByRole("dialog").getByRole("button", { name: "Change the plan" }).click();
  await expect(usage(page)).toContainText("1 of 3");

  await payment(page).getByRole("button", { name: "End the plan" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "End the plan" }).click();
  await expect(payment(page)).toContainText("Ends on");
  await payment(page).getByRole("button", { name: "Keep the plan as it is" }).click();
  await expect(payment(page)).toContainText("Renews on");
  await payment(page).getByRole("button", { name: "Card and invoices" }).click();
  await expect(page.getByRole("heading", { name: "Stand-in portal" })).toBeVisible();

  const [subscription] = polar.polar.live();
  if (subscription === undefined) throw new Error("expected a subscription");
  subscription.status = "canceled";
  expect(await polar.deliver("subscription.revoked", subscription, "the-end")).toBe(200);
  expect(await polar.deliver("subscription.revoked", subscription, "the-end")).toBe(200);
  await open(page, "/plan");
  await expect(page.getByRole("heading", { name: "Your plan: Free" })).toBeVisible();
  await expect(usage(page)).toContainText("15 of 10");
  await expect(usage(page)).toContainText("10 bought credits left");
  await page.screenshot(picture("over-the-free-plan.png"));
  await open(page, "/p/shop/strings");
  await expect(page.getByText("This text has more words than fit").first()).toBeVisible();

  expect((await page.request.post("/api/polar", { data: {} })).status()).toBe(403);
  const visitor = await (await browser.newContext()).newPage();
  await visitor.goto(`${SERVER_URL}/`);
  await visitor.getByRole("link", { name: "Pricing" }).click();
  await expect(visitor.getByRole("heading", { name: "Pricing", level: 1 })).toBeVisible();
  await expect(visitor.getByText("$190 a year")).toBeVisible();
  await visitor.screenshot(picture("pricing.png"));
});

test("a person who left the workspace can still end the plan they pay for", async ({
  page,
}, testInfo) => {
  const own = await startOwnServer(SERVER_PORT, BILLING);
  server = own;
  await signUp(page, "Lan", "Acme");
  await open(page, "/plan");
  await choose(page, "Pro, \\$19 a month", "Go to payment");
  await page.getByRole("button", { name: "Pay" }).click();
  await expect(page.getByRole("heading", { name: "Your plan: Pro" })).toBeVisible();
  await open(page, "/workspaces/new");
  await page.getByLabel("Workspace name").fill("Elsewhere");
  await page.getByRole("button", { name: "Create workspace" }).click();
  await expect(page.getByRole("heading", { name: "Elsewhere" })).toBeVisible();
  await open(page, "/account");
  await expect(page.getByRole("heading", { name: "Delete account" })).toBeVisible();
  await expect(page.getByText("Plans you still pay for")).toBeHidden();
  await own.restart(async (database) => {
    await database.execute(
      "delete from member where workspace_id in (select id from workspace where name = 'Acme')",
    );
  });

  await open(page, "/account");
  const left = page.getByRole("region", { name: "Plans you still pay for" });
  await expect(left).toContainText("You left these workspaces");
  await page.screenshot({ path: testInfo.outputPath("plan-left-behind.png"), fullPage: true });
  await page.getByRole("button", { name: "Delete account…" }).click();
  const goodbye = page.getByRole("dialog", { name: "Delete account" });
  await goodbye.getByLabel("Password").fill(password);
  await goodbye.getByRole("button", { name: "Delete account" }).click();
  await expect(alert(page)).toContainText("Acme has a paid plan. End the plan first");
  await goodbye.getByRole("button", { name: "Cancel" }).click();
  await left.getByRole("button", { name: "End the plan of Acme" }).click();
  await expect(left).toContainText("You are not charged again");
  expect(polar.polar.live().filter((held) => held.cancel_at_period_end !== true)).toEqual([]);

  const invite = await page.request.post("/api/auth/organization/invite-member", {
    data: { email: "nam@billing.test", role: "owner" },
  });
  expect(invite.status()).toBe(404);
});
