import { type Browser, expect, type Page, test } from "@playwright/test";
import { addPublication, createProject, importStrings, open, password, signedIn } from "./helpers";
import { passOn, servePage, startNextApp } from "./web-pages";

const NEXT_SCENARIO_MS = 360_000;
const SCENARIO_MS = 180_000;
const SOON = { timeout: 60_000 };
const SHOP_PORT = 3410;
const GATE_PORT = 3411;
const PAGE_PORT = 3412;
const nearby = { permissions: ["local-network-access"] };

const english = {
  "shop.title": "Bus tickets",
  "shop.pay": "Pay {amount, number, ::currency/EUR}",
  "shop.seats": "{count, plural, one {# seat left} other {# seats left}}",
  "shop.terms": "By paying you accept the <terms>terms</terms>.",
};
const vietnamese = {
  "shop.title": "Vé xe khách",
  "shop.pay": "Thanh toán {amount, number, ::currency/EUR}",
  "shop.seats": "{count, plural, other {Còn # chỗ}}",
  "shop.terms": "Khi trả tiền, bạn đồng ý với <terms>điều khoản</terms>.",
};

async function publishShop(browser: Browser, name: string, slug: string) {
  const { page } = await signedIn(browser, "owner@acme.test", nearby);
  await createProject(page, name, "vi");
  await importStrings(page, slug, english);
  await importStrings(page, slug, vietnamese, { lang: "vi", status: "approved" });
  const address = await addPublication(page, slug, "Shop");
  return { page, address, tessera: new URL(address).origin };
}

async function addWebsite(page: Page, slug: string, website: string) {
  await open(page, `/p/${slug}/publishing`);
  await page.getByLabel("Address of the website").fill(website);
  await page.getByRole("button", { name: "Add website" }).click();
  await expect(page.getByText(new URL(website).origin, { exact: true })).toBeVisible();
}

const ON_THE_WORDS = { position: { x: 8, y: 8 } };

async function pressOn(page: Page, text: RegExp | string, key: string) {
  await page.bringToFront();
  await page.keyboard.down("Alt");
  const words = page.getByText(text).first();
  await expect(async () => {
    await words.hover({ position: { x: 4, y: 6 } });
    await words.hover(ON_THE_WORDS);
    await expect(page.getByText(key, { exact: true })).toBeVisible({ timeout: 500 });
  }).toPass();
  await words.click(ON_THE_WORDS);
  await page.keyboard.up("Alt");
}

async function editorFrom(page: Page, text: RegExp | string, key: string): Promise<Page> {
  const opening = page.waitForEvent("popup");
  await pressOn(page, text, key);
  return opening;
}

test("a Next.js app in production shows the published texts, is edited where it stands, and survives an address that is down", async ({
  browser,
}, testInfo) => {
  test.setTimeout(NEXT_SCENARIO_MS);
  const shop = `http://localhost:${SHOP_PORT}`;
  const { page: owner, address, tessera } = await publishShop(browser, "Shop", "shop");
  await addWebsite(owner, "shop", `${shop}/checkout?from=mail`);
  const closeGate = await passOn(GATE_PORT, tessera);
  const stopShop = await startNextApp(SHOP_PORT, {
    TESSERA_ADDRESS: address.replace(tessera, `http://localhost:${GATE_PORT}`),
    TESSERA_URL: tessera,
  });
  const answered = async () => (await fetch(shop, { cache: "no-store" })).text();
  try {
    await expect.poll(() => answered().catch(() => ""), SOON).toContain("Vé xe khách");
    expect(await answered()).toMatch(/Thanh toán 12,00/);

    const visitor = await (await browser.newContext(nearby)).newPage();
    const problems: string[] = [];
    visitor.on("console", (said) => {
      const { url } = said.location();
      if (said.type() !== "error" || url.endsWith("/favicon.ico")) return;
      problems.push(`${said.text()} ${url}`);
    });
    visitor.on("pageerror", (error) => problems.push(error.message));
    await open(visitor, shop);
    await expect(visitor.getByRole("heading")).toHaveText("Vé xe khách");
    await expect(visitor.getByText("Còn 3 chỗ")).toBeVisible();
    const terms = visitor.getByRole("link", { name: "điều khoản" });
    await expect(terms).toHaveAttribute("href", "/terms");
    await visitor.getByRole("button", { name: "English" }).click();
    await expect(visitor.getByRole("button", { name: "Pay €12.00" })).toBeVisible();
    await visitor.getByRole("button", { name: "Tiếng Việt" }).click();

    const editor = await editorFrom(visitor, /^Thanh toán/, "shop.pay");
    await editor.waitForLoadState("networkidle");
    await editor.getByLabel("Email").fill("owner@acme.test");
    await editor.getByLabel("Password").fill(password);
    await editor.getByRole("button", { name: "Sign in" }).click();
    await expect(editor.getByText(`Shop, shown on ${shop}`)).toBeVisible();
    await expect(editor.getByText("shop.pay", { exact: true })).toBeVisible();
    const translation = editor.getByLabel("Translation", { exact: true });
    await expect(translation).toHaveValue(vietnamese["shop.pay"]);
    await translation.fill("Trả tiền");
    await expect(editor.getByRole("button", { name: "Approve" })).toBeDisabled();
    await translation.fill("Mua vé {amount, number, ::currency/EUR}");
    await editor.screenshot({ path: testInfo.outputPath("edit-window.png"), fullPage: true });
    await editor.getByRole("button", { name: "Approve" }).click();
    await expect(editor.getByRole("status")).toHaveText("Saved. The page shows it now.");
    await expect(visitor.getByRole("button", { name: /^Mua vé 12,00/ })).toBeVisible();

    await pressOn(visitor, "Còn 3 chỗ", "shop.seats");
    await expect(editor.getByText("shop.seats", { exact: true })).toBeVisible();
    await expect.poll(answered, SOON).toMatch(/Mua vé 12,00/);
    expect(problems).toEqual([]);

    await closeGate();
    const late = await (await browser.newContext(nearby)).newPage();
    for (let visit = 0; visit < 2; visit += 1) {
      await open(late, shop);
      await expect(late.getByRole("heading")).toHaveText("Vé xe khách");
      await expect(late.getByRole("button", { name: /^Mua vé 12,00/ })).toBeVisible();
      await expect(late.getByText("Còn 3 chỗ")).toBeVisible();
    }
  } finally {
    await stopShop();
    await closeGate();
  }
});

test("a page with the script tag is edited by those who may, and a website that is not listed gets nothing", async ({
  browser,
}, testInfo) => {
  test.setTimeout(SCENARIO_MS);
  const listed = `http://localhost:${PAGE_PORT}`;
  const unlisted = `http://127.0.0.1:${PAGE_PORT}`;
  const { page: owner, address, tessera } = await publishShop(browser, "Kiosk", "kiosk");
  await addWebsite(owner, "kiosk", listed);
  const closePage = await servePage(
    PAGE_PORT,
    `<!doctype html><html lang="vi"><title>Kiosk</title>
     <script src="${tessera}/sdk/tessera.js" data-from="${address}" data-fallback="en"></script>
     <h1 data-t="shop.title">Vé</h1>
     <p data-t="shop.seats" data-t-values='{"count": 7}'></p>
     <input data-t-placeholder="shop.title">`,
  );
  try {
    const { page: linh } = await signedIn(browser, "linh@acme.test", nearby);
    await open(linh, listed);
    await expect(linh.getByRole("heading")).toHaveText("Vé xe khách");
    await expect(linh.getByText("Còn 7 chỗ")).toBeVisible();
    await expect(linh.getByPlaceholder("Vé xe khách")).toBeVisible();

    const editor = await editorFrom(linh, "Vé xe khách", "shop.title");
    const translation = editor.getByLabel("Translation", { exact: true });
    await translation.fill("Vé tàu");
    await editor.getByRole("button", { name: "Save draft" }).click();
    await expect(editor.getByRole("status")).toHaveText(
      "Saved. The page shows it once it is approved and published.",
    );
    await expect(linh.getByRole("heading")).toHaveText("Vé xe khách");

    await translation.fill("Vé máy bay");
    await pressOn(linh, "Còn 7 chỗ", "shop.seats");
    await expect(editor.getByRole("alertdialog")).toContainText("this one is not saved");
    await editor.getByRole("button", { name: "Keep editing" }).click();
    await expect(translation).toHaveValue("Vé máy bay");
    await pressOn(linh, "Còn 7 chỗ", "shop.seats");
    await editor.getByRole("button", { name: "Drop my change" }).click();
    await expect(translation).toHaveValue(vietnamese["shop.seats"]);
    await editor.close();

    await open(linh, unlisted);
    const refused = await editorFrom(linh, "Vé xe khách", "shop.title");
    await expect(
      refused.getByText(`${unlisted} is not one of the websites of Kiosk`),
    ).toBeVisible();
    await expect(refused.getByText("A person who manages the project can add it")).toBeVisible();
    await expect(refused.getByRole("textbox")).toHaveCount(0);
    await expect(refused.getByText("shop.title")).toHaveCount(0);
    await refused.screenshot({ path: testInfo.outputPath("not-listed.png"), fullPage: true });

    await open(owner, unlisted);
    const asking = await editorFrom(owner, "Vé xe khách", "shop.title");
    await asking.getByRole("button", { name: `Add ${unlisted}` }).click({ delay: 600 });
    await expect(asking.getByLabel("Translation", { exact: true })).toHaveValue("Vé tàu");
    await asking.getByLabel("Language", { exact: true }).selectOption("en");
    await asking.getByLabel("Source", { exact: true }).fill("Train tickets");
    await asking.getByRole("button", { name: "Save", exact: true }).click();
    await expect(asking.getByRole("status")).toHaveText("Saved. The page shows it now.");

    await open(owner, "/p/kiosk/publishing");
    await owner.screenshot({ path: testInfo.outputPath("websites.png"), fullPage: true });
    await owner.getByRole("button", { name: `Remove ${unlisted}` }).click();
    await expect(owner.getByText(unlisted)).toBeHidden();
  } finally {
    await closePage();
  }
});
