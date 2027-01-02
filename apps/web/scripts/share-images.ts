import { statSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "@playwright/test";

const SIZE = { width: 1200, height: 630 };
const folder = fileURLToPath(new URL("../public/site/", import.meta.url));
const [, , address = "http://localhost:3000", browserPath] = process.argv;

const PAGES = [
  ["home-en", "/"],
  ["home-vi", "/vi"],
  ["features-en", "/features"],
  ["features-vi", "/vi/features"],
  ["formats-en", "/formats"],
  ["formats-vi", "/vi/formats"],
  ["document-en", "/docs"],
] as const;

const STYLE = `
  body.site { max-width: none; height: 630px; padding: 64px 72px; overflow: hidden; }
  body.site > *:not(.site-top, main, .site-words), main > *:not(h1, .site-hero) { display: none; }
  .site-hero .site-words, .site-hero .site-actions, .site-lead { display: none; }
  .brand-mark { width: 52px; height: 52px; }
  .site-top { display: block; padding: 0; }
  .site-top > *:not(.brand) { display: none; }
  .site-top .brand { font-size: 40px; gap: 20px; }
  .site h1 { margin: 56px 0 0; font-size: 78px; }
  .site-hero { display: block; padding: 0; }
  body > .site-words { position: fixed; right: 0; bottom: 0; left: 0; grid-template-columns: repeat(6, 1fr); gap: 0; }
  .site-words span { min-height: 130px; border-radius: 0; font-size: 26px; }
`;

const browser = await chromium.launch(
  browserPath === undefined ? {} : { executablePath: browserPath },
);
const page = await browser.newPage({ viewport: SIZE, colorScheme: "light" });
await page.goto(`${address}/`);
const words = await page.locator(".site-words").evaluate((element) => element.outerHTML);
for (const [name, path] of PAGES) {
  await page.goto(address + path, { waitUntil: "networkidle" });
  await page.addStyleTag({ content: STYLE });
  await page.evaluate((html) => document.body.insertAdjacentHTML("beforeend", html), words);
  const file = join(folder, `share-${name}.png`);
  await page.screenshot({ path: file });
  console.info(`${file}: ${Math.round(statSync(file).size / 1024)} KB`);
}
await browser.close();
