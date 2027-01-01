import { expect, test } from "@playwright/test";
import { open, signedIn } from "./helpers";

test("a developer maintains the glossary; a translator only reads it", async ({
  browser,
}, testInfo) => {
  const developer = await signedIn(browser, "dev@acme.test");
  await open(developer.page, "/p/demo");
  await developer.page.getByRole("link", { name: "Glossary" }).click();
  await expect(developer.page.getByText("The glossary is empty.")).toBeVisible();

  const createTerm = developer.page.waitForRequest(
    (request) => request.method() === "POST" && (request.postData() ?? "").includes("Kopi Club"),
  );
  await developer.page.getByRole("button", { name: "Add term" }).click();
  const keepDialog = developer.page.getByRole("dialog", { name: "Add a term" });
  await keepDialog.getByLabel("Term").fill("Kopi Club");
  await expect(keepDialog.getByLabel("Translation in vi")).toHaveCount(0);
  await keepDialog.getByLabel("Match upper and lower case exactly").check();
  await keepDialog.getByLabel("Note").fill("Brand name");
  await keepDialog.getByRole("button", { name: "Save term" }).click();
  const developerRequest = await createTerm;
  const kept = developer.page.getByRole("row", { name: /Kopi Club/ });
  await expect(kept).toContainText("Keep as it is");
  await expect(kept).toContainText("Exact case · Brand name");

  await developer.page.getByRole("button", { name: "Add term" }).click();
  const fixedDialog = developer.page.getByRole("dialog", { name: "Add a term" });
  await fixedDialog.getByLabel("Term").fill("pickup");
  await fixedDialog.getByLabel("Rule").selectOption("translate");
  await fixedDialog.getByLabel("Translation in vi").fill("nhận tại quầy");
  await fixedDialog.getByRole("button", { name: "Save term" }).click();
  const fixed = developer.page.getByRole("row", { name: /pickup/ });
  await expect(fixed).toContainText("Fixed translation");
  await expect(fixed).toContainText("nhận tại quầy");

  await developer.page.getByRole("button", { name: "Add term" }).click();
  const repeated = developer.page.getByRole("dialog", { name: "Add a term" });
  await repeated.getByLabel("Term").fill("pickup");
  await repeated.getByRole("button", { name: "Save term" }).click();
  await expect(repeated.getByRole("alert")).toContainText('"pickup" is already in the glossary.');
  await repeated.getByRole("button", { name: "Cancel" }).click();

  await developer.page.getByRole("button", { name: "Edit pickup" }).click();
  const editDialog = developer.page.getByRole("dialog", { name: "Edit pickup" });
  await expect(editDialog.getByLabel("Translation in vi")).toHaveValue("nhận tại quầy");
  await editDialog.getByLabel("Note").fill("Collecting at the counter");
  await editDialog.getByRole("button", { name: "Save term" }).click();
  await expect(fixed).toContainText("Collecting at the counter");
  await developer.page.screenshot({
    path: testInfo.outputPath("glossary-as-developer.png"),
    fullPage: true,
    animations: "disabled",
  });

  const translator = await signedIn(browser, "linh@acme.test");
  await open(translator.page, "/p/demo/glossary");
  await expect(translator.page.getByRole("row", { name: /Kopi Club/ })).toBeVisible();
  await expect(translator.page.getByRole("row", { name: /pickup/ })).toContainText("nhận tại quầy");
  await expect(translator.page.getByRole("main").getByRole("button")).toHaveCount(0);
  await translator.page.screenshot({
    path: testInfo.outputPath("glossary-as-translator.png"),
    fullPage: true,
    animations: "disabled",
  });

  const { cookie: _cookie, "content-length": _length, ...headers } = developerRequest.headers();
  const forged = await translator.context.request.fetch(developerRequest.url(), {
    method: "POST",
    headers,
    data: (developerRequest.postData() ?? "").replace("Kopi Club", "Forged"),
  });
  expect(forged.status()).toBe(403);
  expect(await forged.text()).toContain("Your role (translator) is not allowed");
  await translator.page.reload({ waitUntil: "networkidle" });
  await expect(translator.page.getByRole("row", { name: /Forged/ })).toHaveCount(0);

  await developer.page.getByRole("button", { name: "Delete Kopi Club" }).click();
  await expect(developer.page.getByRole("row", { name: /Kopi Club/ })).toHaveCount(0);
  await expect(fixed).toBeVisible();

  await translator.context.close();
  await developer.context.close();
});
