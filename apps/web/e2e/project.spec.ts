import { expect, test } from "@playwright/test";
import { open, password, signedIn } from "./helpers";

test("a developer creates a project and manages its languages; a translator cannot", async ({
  browser,
}, testInfo) => {
  const owner = await signedIn(browser, "owner@acme.test");
  await owner.page.getByRole("link", { name: "Team", exact: true }).click();
  await owner.page.getByRole("button", { name: "Invite member" }).click();
  const inviteDialog = owner.page.getByRole("dialog", { name: "Invite a member" });
  await inviteDialog.getByLabel("Email").fill("dev@acme.test");
  await inviteDialog.getByLabel("Role").selectOption("developer");
  await inviteDialog.getByRole("button", { name: "Create invitation" }).click();
  const link = (await owner.page.getByLabel("Invite link").textContent()) ?? "";
  await owner.context.close();

  const developerContext = await browser.newContext();
  const developer = await developerContext.newPage();
  await open(developer, new URL(link).pathname);
  await developer.getByLabel("Name").fill("Dao Developer");
  await developer.getByLabel("Password").fill(password);
  await developer.getByRole("button", { name: "Create account and join" }).click();
  await expect(developer.getByRole("heading", { name: "Acme" })).toBeVisible();
  await expect(developer.getByText("This workspace has no project yet.")).toBeVisible();

  await developer.getByRole("link", { name: "New project" }).click();
  await developer.getByLabel("Project name").fill("Demo");
  await expect(developer.getByLabel("Source language")).toHaveValue("en");
  await developer.getByLabel("Target languages").fill("vi");
  await developer.getByRole("button", { name: "Create project" }).click();
  await expect(developer).toHaveURL(/\/p\/demo\/settings$/);
  await expect(developer.getByRole("heading", { name: "Demo", level: 1 })).toBeVisible();

  const languages = developer.getByRole("region", { name: "Target languages" });
  const addLanguage = developer.waitForRequest(
    (request) => request.method() === "POST" && (request.postData() ?? "").includes('"lang"'),
  );
  await languages.getByLabel("Language code").fill("ja");
  await languages.getByRole("button", { name: "Add language" }).click();
  const developerRequest = await addLanguage;
  await expect(languages.getByRole("row", { name: "ja" })).toBeVisible();
  await expect(languages.getByLabel("Language code")).toHaveValue("");

  await languages.getByLabel("Language code").fill("en");
  await languages.getByRole("button", { name: "Add language" }).click();
  await expect(languages.getByRole("alert").last()).toContainText("en is the source language");

  await languages.getByRole("button", { name: "Remove ja" }).click();
  await expect(languages.getByRole("row", { name: "ja" })).toHaveCount(0);
  await expect(languages.getByRole("row", { name: "vi" })).toBeVisible();
  await developer.screenshot({
    path: testInfo.outputPath("project-settings-as-developer.png"),
    fullPage: true,
    animations: "disabled",
  });

  await developer.getByRole("link", { name: "Overview" }).click();
  await expect(developer.getByText("This project has no keys yet.")).toBeVisible();
  await expect(developer.getByRole("listitem").filter({ hasText: "Tiếng Việt" })).toContainText(
    "0%",
  );

  await developer.getByRole("link", { name: "Tessera" }).click();
  const card = developer.getByRole("link", { name: /Demo/ });
  await expect(card).toContainText("vi");
  await expect(card).not.toContainText("ja");
  const picker = developer.getByRole("combobox", { name: "Project", exact: true });
  await expect(picker).toContainText("Demo");
  await developer.screenshot({
    path: testInfo.outputPath("home-with-project.png"),
    fullPage: true,
    animations: "disabled",
  });

  await picker.selectOption({ label: "Demo" });
  await expect(developer).toHaveURL(/\/p\/demo\/strings$/);
  await expect(developer.getByText("No keys yet")).toBeVisible();

  const translator = await signedIn(browser, "linh@acme.test");
  await expect(translator.page.getByRole("link", { name: "New project" })).toHaveCount(0);
  await translator.page.getByRole("link", { name: /Demo/ }).click();
  await translator.page.getByRole("link", { name: "Settings" }).click();
  const readOnly = translator.page.getByRole("region", { name: "Target languages" });
  await expect(readOnly.getByRole("row", { name: "vi" })).toBeVisible();
  await expect(translator.page.getByRole("main").getByRole("button")).toHaveText(["Copy address"]);
  await translator.page.screenshot({
    path: testInfo.outputPath("project-settings-as-translator.png"),
    fullPage: true,
    animations: "disabled",
  });

  await open(translator.page, "/projects/new");
  await expect(translator.page).toHaveURL(/\/$/);

  const { cookie: _cookie, "content-length": _length, ...headers } = developerRequest.headers();
  const forged = await translator.context.request.fetch(developerRequest.url(), {
    method: "POST",
    headers,
    data: (developerRequest.postData() ?? "").replace('"ja"', '"de"'),
  });
  expect(forged.status()).toBe(403);
  expect(await forged.text()).toContain("This takes the right to manage it");
  await translator.page.reload({ waitUntil: "networkidle" });
  await open(translator.page, "/p/demo/settings");
  await expect(readOnly.getByRole("row", { name: "de" })).toHaveCount(0);

  await open(translator.page, "/p/nothing-here");
  await expect(translator.page.getByRole("heading", { name: "Project unavailable" })).toBeVisible();

  await translator.context.close();
  await developerContext.close();
});
