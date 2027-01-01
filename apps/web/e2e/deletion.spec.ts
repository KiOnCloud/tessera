import { expect, test } from "@playwright/test";
import { createProject, importStrings, open, password, signedIn } from "./helpers";

test("a person empties the trash, deletes a project, a workspace and then their account", async ({
  browser,
}, testInfo) => {
  test.setTimeout(60_000);
  const { page, context } = await signedIn(browser, "owner@acme.test");
  await page.getByRole("link", { name: "Team", exact: true }).click();
  await page.getByRole("button", { name: "Invite member" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Email").fill("leaving@acme.test");
  await dialog.getByLabel("Role").selectOption("translator");
  await dialog.getByLabel("Languages").fill("vi");
  await dialog.getByRole("button", { name: "Create invitation" }).click();
  const link = (await page.getByLabel("Invite link").textContent()) ?? "";
  await page.getByRole("button", { name: "Done" }).click();

  await createProject(page, "Short lived", "vi");
  await importStrings(page, "short-lived", { "old.key": "Old" });
  await open(page, "/p/short-lived/strings");
  await page.getByLabel("Select old.key").check();
  await page.getByRole("button", { name: "Delete keys…" }).click();
  await dialog.getByRole("button", { name: "Delete keys" }).click();
  await expect(page.getByText("1 key deleted.")).toBeVisible();
  await open(page, "/p/short-lived/activity");
  await page.getByRole("button", { name: "Delete old.key for good" }).click();
  await dialog.getByRole("button", { name: "Delete for good" }).click();
  await expect(page.getByRole("status")).toContainText("old.key is deleted for good.");
  await expect(page.getByText("The trash is empty.")).toBeVisible();

  await open(page, "/p/short-lived/settings");
  await page.getByRole("button", { name: "Delete project…" }).click();
  await dialog.getByLabel("Project name").fill("Short live");
  await dialog.getByRole("button", { name: "Delete project" }).click();
  await expect(dialog.getByRole("alert")).toContainText("Type Short lived to confirm");
  await page.screenshot({ path: testInfo.outputPath("delete-project.png") });
  await dialog.getByLabel("Project name").fill("Short lived");
  await dialog.getByRole("button", { name: "Delete project" }).click();
  await expect(page.getByRole("heading", { name: "Acme" })).toBeVisible();
  await expect(page.getByRole("link", { name: /Short lived/ })).toHaveCount(0);

  await open(page, "/account");
  await expect(page.getByText("You are the only owner of Acme")).toBeVisible();
  await context.close();

  const leavingContext = await browser.newContext();
  const leaving = await leavingContext.newPage();
  await open(leaving, new URL(link).pathname);
  await leaving.getByLabel("Name").fill("Lan Leaving");
  await leaving.getByLabel("Password").fill(password);
  await leaving.getByRole("button", { name: "Create account and join" }).click();
  await expect(leaving.getByRole("link", { name: "Lan Leaving" })).toBeVisible();
  for (const name of ["Trial one", "Trial two"]) {
    await open(leaving, "/workspaces/new");
    await leaving.getByLabel("Workspace name").fill(name);
    await leaving.getByRole("button", { name: "Create workspace" }).click();
    await expect(leaving.getByRole("heading", { name })).toBeVisible();
  }
  await open(leaving, "/team");
  await leaving.getByRole("button", { name: "Delete workspace…" }).click();
  const confirm = leaving.getByRole("dialog");
  await confirm.getByLabel("Workspace name").fill("Trial two");
  await confirm.getByRole("button", { name: "Delete workspace" }).click();
  await expect(leaving.getByRole("heading", { name: "Trial two" })).toHaveCount(0);

  await open(leaving, "/account");
  await leaving.getByLabel("Your name").fill("Lan Gone");
  await leaving.getByRole("button", { name: "Save name" }).click();
  await expect(leaving.getByRole("link", { name: "Lan Gone" })).toBeVisible();
  await expect(leaving.getByText("You are the only member of Trial one")).toBeVisible();
  await leaving.screenshot({ path: testInfo.outputPath("account.png"), fullPage: true });
  await leaving.getByRole("button", { name: "Delete account…" }).click();
  await confirm.getByLabel("Password").fill("not my password");
  await confirm.getByRole("button", { name: "Delete account" }).click();
  await expect(confirm.getByRole("alert")).not.toBeEmpty();
  await confirm.getByLabel("Password").fill(password);
  await confirm.getByRole("button", { name: "Delete account" }).click();
  await expect(leaving).toHaveURL(/\/sign-in/);

  await leaving.getByLabel("Email").fill("leaving@acme.test");
  await leaving.getByLabel("Password").fill(password);
  await leaving.getByRole("button", { name: "Sign in" }).click();
  await expect(leaving.getByRole("alert")).not.toBeEmpty();
  await expect(leaving).toHaveURL(/\/sign-in/);
  const health = await leaving.request.get("/api/health");
  expect(await health.json()).toMatchObject({ ok: true, failedJobs: 0 });
  await leavingContext.close();
});
