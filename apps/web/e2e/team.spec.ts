import { expect, test } from "@playwright/test";
import { open, password } from "./helpers";

test.describe.configure({ mode: "serial" });

const serverDraftsWithAi = process.env.E2E_TARGET !== "workers";

test("an invited translator joins by link and cannot manage the team", async ({
  browser,
  page,
}, testInfo) => {
  await open(page, "/");
  await expect(page).toHaveURL(/\/sign-in/);
  await page.getByRole("link", { name: "Create an account" }).click();
  await page.getByLabel("Name").fill("Olivia Owner");
  await page.getByLabel("Email").fill("owner@acme.test");
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Create account" }).click();

  await expect(page).toHaveURL(/\/workspaces\/new/);
  await page.getByLabel("Workspace name").fill("Acme");
  await page.getByRole("button", { name: "Create workspace" }).click();
  await expect(page.getByRole("heading", { name: "Acme" })).toBeVisible();

  await page.getByRole("link", { name: "Team", exact: true }).click();
  await page.getByRole("button", { name: "Invite member" }).click();
  const inviteDialog = page.getByRole("dialog", { name: "Invite a member" });
  await inviteDialog.getByLabel("Email").fill("linh@acme.test");
  await inviteDialog.getByLabel("Languages").fill("vi");
  await inviteDialog.getByRole("button", { name: "Create invitation" }).click();
  const link = (await page.getByLabel("Invite link").textContent()) ?? "";
  expect(link).toContain("/invite/");
  await page.getByRole("button", { name: "Done" }).click();
  await expect(page.getByRole("row", { name: /linh@acme\.test/ })).toContainText("translator");

  const translatorContext = await browser.newContext();
  const translator = await translatorContext.newPage();
  await open(translator, new URL(link).pathname);
  await expect(translator.getByText("as translator for vi")).toBeVisible();
  if (serverDraftsWithAi) {
    await expect(translator.getByText(/approved translations to the Claude API/)).toBeVisible();
    await translator.screenshot({ path: testInfo.outputPath("invite-page.png"), fullPage: true });
  }
  await translator.getByLabel("Name").fill("Linh Translator");
  await translator.getByLabel("Password").fill(password);
  await translator.getByRole("button", { name: "Create account and join" }).click();
  await expect(translator.getByRole("heading", { name: "Acme" })).toBeVisible();

  await translator.getByRole("link", { name: "Team", exact: true }).click();
  await expect(translator.getByRole("row", { name: /Linh Translator/ })).toContainText("vi");
  await expect(translator.getByRole("button", { name: "Invite member" })).toHaveCount(0);
  await expect(translator.getByRole("button", { name: /^(Edit|Remove) / })).toHaveCount(0);
  await expect(translator.getByRole("heading", { name: "Pending invitations" })).toHaveCount(0);
  await translator.screenshot({
    path: testInfo.outputPath("team-as-translator.png"),
    fullPage: true,
  });

  await page.reload({ waitUntil: "networkidle" });
  const memberUpdate = page.waitForRequest(
    (request) => request.method() === "POST" && (request.postData() ?? "").includes("memberId"),
  );
  await page.getByRole("button", { name: "Edit Linh Translator" }).click();
  await page.getByRole("textbox", { name: "Languages" }).fill("vi, ko");
  await page.getByRole("button", { name: "Save" }).click();
  const ownerRequest = await memberUpdate;
  await expect(page.getByRole("row", { name: /Linh Translator/ })).toContainText("ko");
  await page.screenshot({ path: testInfo.outputPath("team-as-owner.png"), fullPage: true });

  const { cookie: _ownerCookie, "content-length": _length, ...headers } = ownerRequest.headers();
  const forged = await translatorContext.request.fetch(ownerRequest.url(), {
    method: "POST",
    headers,
    data: (ownerRequest.postData() ?? "").replace('"ko"', '"ja"'),
  });
  expect(forged.status()).toBe(403);
  expect(await forged.text()).toContain("Your role (translator) is not allowed");

  const fromAnotherSite = await page.context().request.fetch(ownerRequest.url(), {
    method: "POST",
    headers: { ...headers, origin: "https://elsewhere.test", "sec-fetch-site": "cross-site" },
    data: (ownerRequest.postData() ?? "").replace('"ko"', '"ja"'),
  });
  expect(fromAnotherSite.status()).toBe(403);

  await page.reload({ waitUntil: "networkidle" });
  const linhRow = page.getByRole("row", { name: /Linh Translator/ });
  await expect(linhRow).toContainText("ko");
  await expect(linhRow).not.toContainText("ja");
  await translatorContext.close();
});

test("a stranger without an invitation is told sign-up is by invitation", async ({ page }) => {
  await open(page, "/sign-up");
  await expect(page.getByText("Sign-up is by invitation.")).toBeVisible();
  await page.getByLabel("Name").fill("Sam Stranger");
  await page.getByLabel("Email").fill("stranger@else.test");
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Create account" }).click();

  await expect(page.getByRole("alert")).toContainText("Sign-up is by invitation only");
  await expect(page).toHaveURL(/\/sign-up/);
});

test("the password reset page says when the server cannot send email", async ({ page }) => {
  await open(page, "/forgot-password");

  await expect(page.getByText("This server is not set up to send email")).toBeVisible();
});
