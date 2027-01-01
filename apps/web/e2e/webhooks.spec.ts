import { createHmac } from "node:crypto";
import { expect, type Page, test } from "@playwright/test";
import { problemsWith } from "@tessera/core/json-schema";
import { WEBHOOK_DATA, webhookBody } from "@tessera/core/webhook-schemas";
import type { WebhookBody } from "@tessera/core/webhooks";
import { createProject, importStrings, open, signedIn } from "./helpers";
import { RECEIVER_URL, type Received, startReceiver } from "./webhook-receiver";

const onWorkers = process.env.E2E_TARGET === "workers";
const onStaging = onWorkers && process.env.E2E_BASE_URL !== undefined;

const section = (page: Page) => page.getByRole("region", { name: "Webhooks" });
const typeOf = ({ body }: Received) => JSON.parse(body).type;

function signatureOf({ headers, body }: Received, secret: string) {
  const key = Buffer.from(secret.replace("whsec_", ""), "base64");
  const signed = `${headers["webhook-id"]}.${headers["webhook-timestamp"]}.${body}`;
  return `v1,${createHmac("sha256", key).update(signed).digest("base64")}`;
}

test("a receiver hears of changes in signed messages, and a person sees what did not arrive", async ({
  browser,
}, testInfo) => {
  test.skip(onStaging, "a deployed server cannot reach a receiver on this computer");
  const receiver = await startReceiver();
  const { context, page } = await signedIn(browser, "owner@acme.test");
  await createProject(page, "Hooks", "vi");
  await importStrings(page, "hooks", { "cart.empty": "Your cart is empty" });
  await open(page, "/p/hooks/settings");
  await expect(section(page)).toContainText("This project has no webhooks.");

  await section(page).getByRole("button", { name: "Add a webhook" }).click();
  await section(page)
    .getByLabel("Address", { exact: true })
    .fill("http://169.254.169.254/latest/meta-data");
  await section(page).getByRole("button", { name: "Create webhook" }).click();
  await expect(section(page).getByRole("alert")).toContainText("169.254.169.254");
  await section(page).getByLabel("Address", { exact: true }).fill(RECEIVER_URL);
  await section(page).getByLabel("A key was added").uncheck();
  await page.screenshot({ path: testInfo.outputPath("new-webhook.png"), fullPage: true });
  await section(page).getByRole("button", { name: "Create webhook" }).click();
  const shown = page.getByTestId("new-webhook-secret");
  const secret = (await shown.textContent())?.trim() ?? "";
  expect(secret).toMatch(/^whsec_/);
  await section(page).screenshot({
    path: testInfo.outputPath("secret-shown-once.png"),
    mask: [shown],
  });
  await section(page).getByRole("button", { name: "I have saved it" }).click();
  await page.reload({ waitUntil: "networkidle" });
  await expect(page.locator("body")).not.toContainText(secret);

  const item = section(page).getByRole("listitem", { name: RECEIVER_URL });
  await expect(item).toContainText("On · 10 events");
  await item.getByRole("button", { name: "Send a test" }).click();
  await expect.poll(() => receiver.received.map(typeOf)).toEqual(["webhook.test"]);
  const deliveries = item.getByRole("table");
  await expect(deliveries.getByRole("row", { name: /webhook\.test/ })).toContainText("Delivered");

  await open(page, "/p/hooks/strings");
  await page.getByRole("button", { name: /^cart\.empty, Tiếng Việt/ }).click();
  const editor = page.getByRole("complementary", { name: "Translation editor" });
  await editor.getByLabel("Translation", { exact: true }).fill("Giỏ hàng trống");
  await editor.getByRole("button", { name: "Save draft" }).click();
  await expect.poll(() => receiver.received.map(typeOf)).toContain("translation.updated");
  const message = receiver.received.find((one) => typeOf(one) === "translation.updated");
  if (message === undefined) throw new Error("the message is missing");
  expect(message.headers["webhook-signature"]).toBe(signatureOf(message, secret));
  const body: Extract<WebhookBody, { type: "translation.updated" }> = JSON.parse(message.body);
  expect(body).toMatchObject({
    type: "translation.updated",
    project: "hooks",
    by: "person",
    data: { key: "cart.empty", lang: "vi", text: "Giỏ hàng trống", status: "review" },
  });
  const schema = webhookBody(body.type, WEBHOOK_DATA[body.type].data);
  expect(problemsWith(body, schema.json, schema.names)).toEqual([]);
  expect(message.body).not.toContain("owner@acme.test");

  receiver.answerWith(500);
  await editor.getByRole("button", { name: /^Approve/ }).click();
  await expect.poll(() => receiver.received.length).toBe(3);
  await open(page, "/p/hooks/settings");
  await expect(item.getByRole("status")).toContainText("The last message was not accepted");
  await item.getByRole("button", { name: "Deliveries" }).click();
  const refused = item.getByRole("row", { name: /translation\.updated/ }).first();
  await expect(refused).toContainText("Waiting · answered 500");
  await item.screenshot({ path: testInfo.outputPath("deliveries.png") });
  await page.setViewportSize({ width: 390, height: 844 });
  const sideways = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(sideways).toBe(0);
  await page.emulateMedia({ colorScheme: "dark" });
  await item.screenshot({
    path: testInfo.outputPath("deliveries-on-a-phone.png"),
    animations: "disabled",
  });
  await page.setViewportSize({ width: 1280, height: 720 });

  receiver.answerWith(204);
  await item.getByRole("button", { name: "Turn off" }).click();
  await expect(item).toContainText("Off ·");
  await expect(item.getByRole("button", { name: "Send a test" })).toHaveCount(0);
  await item.getByRole("button", { name: "Turn on" }).click();
  await item.getByRole("button", { name: "Delete", exact: true }).click();
  await item.getByRole("button", { name: "Delete this webhook for good" }).click();
  await expect(section(page)).toContainText("This project has no webhooks.");
  await importStrings(page, "hooks", { "cart.empty": "Nothing in your cart" });
  expect(receiver.received).toHaveLength(3);

  await context.close();
  await receiver.stop();
});

test("a person who does not manage the project sees no webhooks", async ({ browser }) => {
  const { context, page } = await signedIn(browser, "linh@acme.test");
  await open(page, "/p/demo/settings");
  await expect(page.getByRole("region", { name: "AI drafts" })).toBeVisible();
  await expect(section(page)).toHaveCount(0);
  await context.close();
});
