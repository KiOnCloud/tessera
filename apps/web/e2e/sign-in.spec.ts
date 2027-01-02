import { expect, type Page, test } from "@playwright/test";
import { createProject, importStrings, open, password } from "./helpers";
import { type SignInStubs, startSignInStubs } from "./sign-in-stubs";

test.describe.configure({ mode: "serial" });

const LONG_SCENARIO_MS = 240_000;
const EMAIL_WITHIN_MS = 150_000;
const CODE = /\b\d{6}\b/;

let stubs: SignInStubs;
let inviteLink = "";

test.beforeAll(async () => {
  stubs = await startSignInStubs();
});
test.afterAll(() => stubs.stop());

async function mailTo(email: string, says: RegExp): Promise<string> {
  const wanted = (mail: { to: string; text: string }) => mail.to === email && says.test(mail.text);
  await expect.poll(() => stubs.mails.some(wanted)).toBe(true);
  const [mail] = stubs.mails.splice(stubs.mails.findLastIndex(wanted), 1);
  return says.exec(mail?.text ?? "")?.[0] ?? "";
}

async function enterCode(page: Page, code: string) {
  await page.getByLabel("Code from the email").fill(code);
  await page.getByRole("button", { name: "Sign in with the code" }).click();
}

async function askCode(page: Page, email: string) {
  await page.getByRole("button", { name: "Email me a code" }).click();
  await page.getByLabel("Email for the code").fill(email);
  await page.getByRole("button", { name: "Send code" }).click();
  await expect(page.getByText(`If ${email} can sign in here, a code is on its way.`)).toBeVisible();
}

async function signOut(page: Page) {
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page.getByRole("heading", { name: "Sign in", level: 1 })).toBeVisible();
}

const waysIn = (page: Page) => page.getByRole("region", { name: "Ways to sign in" });
const acme = (page: Page) => page.getByRole("heading", { name: "Acme" });

test("an owner proves their address with a code and keeps their password", async ({
  page,
}, testInfo) => {
  await open(page, "/sign-up");
  await page.getByLabel("Name").fill("Olivia Owner");
  await page.getByLabel("Email").fill("owner@acme.test");
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Create account" }).click();
  await page.getByLabel("Workspace name").fill("Acme");
  await page.getByRole("button", { name: "Create workspace" }).click();
  await page.getByRole("link", { name: "Team", exact: true }).click();
  await page.getByRole("button", { name: "Invite member" }).click();
  const dialog = page.getByRole("dialog", { name: "Invite a member" });
  await dialog.getByLabel("Email").fill("mai@acme.test");
  await dialog.getByLabel("Languages").fill("vi");
  await dialog.getByRole("button", { name: "Create invitation" }).click();
  await expect(page.getByLabel("Invite link")).toBeVisible();
  await page.getByRole("button", { name: "Done" }).click();
  inviteLink = await mailTo("mai@acme.test", /\/invite\/\S+/);
  await signOut(page);

  await page.screenshot({
    path: testInfo.outputPath("sign-in.png"),
    fullPage: true,
    animations: "disabled",
  });
  await askCode(page, "owner@acme.test");
  const code = await mailTo("owner@acme.test", CODE);
  await enterCode(page, code === "000000" ? "000001" : "000000");
  await expect(page.getByRole("alert")).toContainText("That is not the code.");
  await enterCode(page, code);
  const question = page.getByRole("region", {
    name: "Are the other ways into this account yours?",
  });
  await expect(question).toContainText("Someone created this account as Olivia Owner");
  await question.getByRole("button", { name: "They are mine, keep them" }).click();
  await expect(acme(page)).toBeVisible();
  await signOut(page);
  await page.getByLabel("Email", { exact: true }).fill("owner@acme.test");
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(acme(page)).toBeVisible();
});

test("an invited person joins with a code and connects GitHub", async ({ page }, testInfo) => {
  await open(page, inviteLink);
  await page.getByRole("button", { name: "Email me a code" }).click();
  await page.getByLabel("Your name").fill("Mai Tran");
  await expect(page.getByLabel("Email for the code")).toHaveValue("mai@acme.test");
  await page.getByRole("button", { name: "Send code" }).click();
  await enterCode(page, await mailTo("mai@acme.test", CODE));
  await page.getByRole("button", { name: "Accept invitation" }).click();
  await expect(acme(page)).toBeVisible();

  await open(page, "/account");
  await expect(waysIn(page)).toContainText("Not set");
  stubs.become({ id: 41, email: "mai@home.test", verified: true, name: "maitran" });
  await waysIn(page).getByRole("button", { name: "Connect GitHub" }).click();
  await expect(waysIn(page).getByRole("button", { name: "Disconnect GitHub" })).toBeVisible();
  await page.screenshot({
    path: testInfo.outputPath("ways-in.png"),
    fullPage: true,
    animations: "disabled",
  });
  await signOut(page);

  await page.getByRole("button", { name: "Continue with GitHub" }).click();
  await expect(acme(page)).toBeVisible();
  await expect(page.getByText("Mai Tran")).toBeVisible();

  await open(page, "/account");
  await waysIn(page).getByRole("button", { name: "Disconnect GitHub" }).click();
  await expect(waysIn(page).getByRole("button", { name: "Connect GitHub" })).toBeVisible();
});

test("Google opens the account with the same proven address, and strangers stay out", async ({
  page,
}) => {
  const withGoogle = async () => {
    await open(page, "/sign-in");
    await page.getByRole("button", { name: "Continue with Google" }).click();
  };
  stubs.become("cancels");
  await withGoogle();
  await expect(page.getByRole("alert")).toContainText("The sign-in was cancelled there.");

  stubs.become({ id: 42, email: "stranger@else.test", verified: true, name: "Stranger" });
  await withGoogle();
  await expect(page.getByRole("alert")).toContainText("Sign-up is by invitation only.");

  stubs.become({ id: 43, email: "owner@acme.test", verified: false, name: "Impostor" });
  await withGoogle();
  await expect(page.getByRole("alert")).toContainText("Sign in another way");

  stubs.become({ id: 44, email: "owner@acme.test", verified: true, name: "Olivia" });
  await withGoogle();
  await expect(acme(page)).toBeVisible();
  await expect(page.getByText("Olivia Owner")).toBeVisible();
});

test("the chosen language follows the person to another browser and into their email", async ({
  page,
  browser,
  baseURL,
}) => {
  stubs.become({ id: 45, email: "mai@acme.test", verified: true, name: "Mai" });
  await open(page, "/sign-in");
  await page.getByRole("button", { name: "Continue with Google" }).click();
  await expect(acme(page)).toBeVisible();
  await page.getByLabel("Interface language").selectOption("vi");
  await expect(page.locator("html")).toHaveAttribute("lang", "vi");

  const elsewhere = await browser.newContext({ locale: "en-US", baseURL });
  const other = await elsewhere.newPage();
  await open(other, "/sign-in");
  await expect(other.locator("html")).toHaveAttribute("lang", "en");
  await other.getByRole("button", { name: "Continue with Google" }).click();
  await expect(acme(other)).toBeVisible();
  await expect(other.locator("html")).toHaveAttribute("lang", "vi");

  await open(other, "/account");
  await other.getByRole("button", { name: "Gửi email liên kết để đặt" }).click();
  await mailTo("mai@acme.test", /Mở liên kết này/);
  await elsewhere.close();
});

test("a person named in a comment gets an email, opens it there and stops these emails", async ({
  page,
  browser,
  baseURL,
}) => {
  test.setTimeout(LONG_SCENARIO_MS);
  await open(page, "/sign-in");
  await page.getByLabel("Email", { exact: true }).fill("owner@acme.test");
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(acme(page)).toBeVisible();
  await createProject(page, "Letters", "vi");
  await importStrings(page, "letters", { greeting: "Hello" });
  await signOut(page);

  await page.getByRole("button", { name: "Continue with Google" }).click();
  await expect(acme(page)).toBeVisible();
  await open(page, "/p/letters/strings");
  await page.getByRole("button", { name: /^greeting, Tiếng Việt/ }).click();
  await page.getByLabel("Viết bình luận").fill("@Olivia Owner, chào ai?");
  await page.getByRole("button", { name: "Gửi bình luận" }).click();
  await expect(page.locator(".comment-person")).toHaveText("@Olivia Owner");

  const wanted = (mail: { to: string; text: string }) =>
    mail.to === "owner@acme.test" && mail.text.includes("chào ai?");
  await expect.poll(() => stubs.mails.filter(wanted).length, { timeout: EMAIL_WITHIN_MS }).toBe(1);
  const text = stubs.mails.find(wanted)?.text ?? "";
  expect(text).toContain("Mai Tran named you in a comment on greeting in Letters:");
  const comment = /\/n\/\S+/.exec(text)?.[0] ?? "";
  const stop = /\/stop-emails\?\S+/.exec(text)?.[0] ?? "";

  const elsewhere = await browser.newContext({ locale: "en-US", baseURL });
  const owner = await elsewhere.newPage();
  await open(owner, stop);
  await owner.getByRole("button", { name: "Stop these emails" }).click();
  await expect(owner.getByText("You will get no more emails about comments.")).toBeVisible();
  await open(owner, `${stop}x`);
  await owner.getByRole("button", { name: "Stop these emails" }).click();
  await expect(owner.getByRole("alert")).toContainText("This link cannot be read.");

  await open(owner, comment);
  await owner.getByLabel("Email", { exact: true }).fill("owner@acme.test");
  await owner.getByLabel("Password").fill(password);
  await owner.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(owner).toHaveURL(/\/p\/letters\/strings\?.*thread=/);
  await expect(owner.getByText("chào ai?")).toBeVisible();
  await open(owner, "/account");
  await expect(owner.getByLabel("When a comment names me")).not.toBeChecked();
  await elsewhere.close();
});

test("a person without a password deletes their account right after signing in", async ({
  page,
}) => {
  await open(page, "/sign-in");
  await page.getByRole("button", { name: "Continue with Google" }).click();
  await expect(acme(page)).toBeVisible();
  await open(page, "/account");
  await page.getByRole("button", { name: "Xóa tài khoản…" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("textbox").fill("owner@acme.test");
  await dialog.getByRole("button", { name: "Xóa tài khoản", exact: true }).click();
  await expect(dialog.getByRole("alert")).toContainText("mai@acme.test");
  await dialog.getByRole("textbox").fill("mai@acme.test");
  await dialog.getByRole("button", { name: "Xóa tài khoản", exact: true }).click();
  await expect(page).toHaveURL(/\/sign-in/);
  await page.getByRole("button", { name: "Tiếp tục với Google" }).click();
  await expect(page.getByRole("alert")).toBeVisible();
  await expect(page).toHaveURL(/\/sign-in/);
});
