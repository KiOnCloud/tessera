import type { Client } from "@libsql/client";
import { expect, type Page, test } from "@playwright/test";
import { createProject, importStrings, password } from "./helpers";
import { type OwnServer, startOwnServer } from "./own-server";
import { startMailStub } from "./sign-in-stubs";

const SERVER_PORT = Number(process.env.E2E_PORT ?? 3100) + 96;
const MAIL_PORT = SERVER_PORT + 1;
const DAY_MS = 24 * 60 * 60_000;
const NEWCOMER = "nam@newcomer.test";

let mail: Awaited<ReturnType<typeof startMailStub>>;
let server: OwnServer | undefined;

test.use({ baseURL: `http://localhost:${SERVER_PORT}` });
test.beforeAll(async () => {
  mail = await startMailStub(MAIL_PORT);
});
test.afterAll(async () => {
  await server?.stop();
  await mail.stop();
});

const startWith = (settings: Record<string, string>) =>
  startOwnServer(SERVER_PORT, {
    MAIL_FROM: "Tessera <tessera@tessera.test>",
    SMTP_URL: `smtp://127.0.0.1:${MAIL_PORT}`,
    SUMMARY_TO: "operator@tessera.test",
    ...settings,
  });

const aDayPasses = async (database: Client) => {
  for (const [table, column] of [
    ["user", "created_at"],
    ["project", "created_at"],
    ["guide_step", "reached_at"],
  ]) {
    await database.execute(`update "${table}" set ${column} = ${column} - ${DAY_MS + 60_000}`);
  }
  await database.execute(`update "user" set email_verified = 1`);
  await database.execute(`update job set run_at = 0 where kind = 'guide.send'`);
};

const SEEN_TEXTS = "select count(*) from guide_step where step = 'texts-seen'";
const GUIDE_JOBS = "select count(*) from job where kind in ('guide.send', 'summary.send')";
const OTHER_JOBS = "select count(*) from job where kind = 'trash.purge'";

const guidesTo = (email: string) =>
  mail.mails.filter(({ to, text }) => to === email && text.includes("two emails like this"));

async function signUp(page: Page, name: string, email: string, workspace: string) {
  await page.goto("/sign-up", { waitUntil: "networkidle" });
  await page.getByLabel("Name").fill(name);
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Create account" }).click();
  await page.getByLabel("Workspace name").fill(workspace);
  await page.getByRole("button", { name: "Create workspace" }).click();
  await expect(page.getByRole("heading", { name: workspace })).toBeVisible();
}

test("a newcomer without texts gets one email, one more without a translation, and can stop them", async ({
  page,
}, testInfo) => {
  test.setTimeout(240_000);
  server = await startWith({ FEATURES: "guide-emails" });
  await signUp(page, "Nam", NEWCOMER, "Newcomer");

  await server.restart(aDayPasses);
  await expect.poll(() => guidesTo(NEWCOMER).length).toBe(1);
  const first = guidesTo(NEWCOMER)[0]?.text ?? "";
  expect(first).toContain("no texts in it yet");
  expect(first).toContain(`${server.url}/projects/new`);

  await server.restart(aDayPasses);
  await createProject(page, "Shop", "vi");
  await importStrings(page, "shop", { "cart.pay": "Pay", "cart.title": "Your cart" });
  await server.restart(aDayPasses);
  await expect.poll(() => server?.ask(SEEN_TEXTS)).toBe(1);
  expect(guidesTo(NEWCOMER)).toHaveLength(1);
  await server.restart(aDayPasses);
  await expect.poll(() => guidesTo(NEWCOMER).length).toBe(2);
  const second = guidesTo(NEWCOMER)[1]?.text ?? "";
  expect(second).toContain("Your 2 texts are in Tessera");
  expect(second).toContain(`${server.url}/p/shop/strings`);

  await server.restart(aDayPasses);
  await page.goto("/account", { waitUntil: "networkidle" });
  const wants = page.getByLabel("With help to get started");
  await expect(wants).toBeChecked();
  const stopLink = second.split("\n").find((line) => line.includes("/stop-emails?")) ?? "";
  await page.goto(stopLink.trim(), { waitUntil: "networkidle" });
  await expect(
    page.getByRole("heading", { name: "Stop emails that help you start?" }),
  ).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath("stop-guide-emails.png") });
  await page.getByRole("button", { name: "Stop these emails" }).click();
  await expect(page.getByText("You will get no more of these emails.")).toBeVisible();
  await page.goto("/account", { waitUntil: "networkidle" });
  await expect(wants).not.toBeChecked();
  await expect(page.getByLabel("When a comment names me")).toBeChecked();
  expect(guidesTo(NEWCOMER)).toHaveLength(2);
});

test("a server without the flag never writes to newcomers and shows no switch for it", async ({
  page,
}) => {
  test.setTimeout(120_000);
  await server?.stop();
  mail.mails.length = 0;
  server = await startWith({});
  await signUp(page, "Nam", NEWCOMER, "Newcomer");
  await server.restart(aDayPasses);
  await page.goto("/account", { waitUntil: "networkidle" });
  await expect(page.getByLabel("When a comment names me")).toBeVisible();
  await expect(page.getByLabel("With help to get started")).toHaveCount(0);
  expect(await server.ask(OTHER_JOBS)).toBe(1);
  expect(await server.ask(GUIDE_JOBS)).toBe(0);
  expect(mail.mails).toEqual([]);
});
