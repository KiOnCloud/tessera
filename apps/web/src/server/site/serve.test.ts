import { expect, test } from "vitest";
import type { SiteSettings } from "./document";
import { PUBLIC_PAGES, renderPage } from "./pages";
import { answerPublicPage, PUBLIC_PATHS, SHARE_IMAGES } from "./serve";

const ORIGIN = "https://tessera.test";
const SETTINGS: SiteSettings = {
  origin: ORIGIN,
  isOpenForSignUp: false,
  statusUrl: undefined,
  plans: null,
  links: [{ label: "Privacy & terms", url: "https://example.test/privacy" }],
};
const ROUTES = Object.keys(import.meta.glob("../../routes/**/*.{ts,tsx}"));
const REPOSITORY = Object.keys(
  import.meta.glob([
    "../../../../../*",
    "../../../../../{docs,packages/react}/**",
    "!**/node_modules/**",
  ]),
);
const PICTURES: Record<string, string> = import.meta.glob("../../../public/site/*.png", {
  query: "?inline",
  import: "default",
  eager: true,
});

const ask = (path: string, init?: RequestInit, settings = SETTINGS) =>
  answerPublicPage(new Request(`http://internal.test${path}`, init), settings);

async function read(path: string, settings?: SiteSettings): Promise<string> {
  const response = ask(path, undefined, settings);
  if (response === null) throw new Error(`${path} is not a public page`);
  return response.text();
}

const pages = PUBLIC_PAGES.map((page) => [page.path, page] as const);

test.each(pages)("%s is a whole page that search engines can describe", async (path, page) => {
  const html = await read(path);
  const { title, description } = renderPage(page);
  expect(title).not.toBe("");
  expect(description.length).toBeGreaterThan(40);
  expect(html.startsWith(`<!doctype html><html lang="${page.locale}">`)).toBe(true);
  expect(html).toContain(`<link rel="canonical" href="${ORIGIN}${path}">`);
  expect(html.match(/<h1[ >]/g)).toHaveLength(1);
  const prose = html.slice(html.indexOf("<main>")).replace(/<code>[^<]*<\/code>/g, "");
  expect(prose).not.toMatch(/\*\*|\]\(|\|---|```/);
});

test.each(pages)("every link of %s leads somewhere", async (path) => {
  const html = await read(path);
  const appPages = ["/sign-in", "/sign-up"];
  for (const [, address = ""] of html.matchAll(/<a [^>]*href="([^"]+)"/g)) {
    if (address.startsWith("http")) continue;
    const [target = "", anchor] = address.split("#");
    if (appPages.includes(target)) continue;
    expect(PUBLIC_PATHS, `${path} links to ${address}`).toContain(target || path);
    if (anchor === undefined) continue;
    expect(await read(target || path), `${path} links to ${address}`).toContain(` id="${anchor}"`);
  }
});

test("links from the docs to other files of the repository name a file that exists", () => {
  for (const { source } of PUBLIC_PAGES) {
    for (const [, file = ""] of source.matchAll(/tessera\/blob\/main\/([^)#\s]+)/g)) {
      expect(
        REPOSITORY.some((known) => known.startsWith(`../../../../../${file}`)),
        file,
      ).toBe(true);
    }
  }
});

test("no public page takes an address of the app", () => {
  const routes = ROUTES.map((file) =>
    file
      .replace("../../routes", "")
      .replace(/\.tsx?$/, "")
      .replaceAll(".", "/"),
  );
  expect(routes).toContain("/sign-in");
  for (const path of PUBLIC_PATHS) {
    expect(routes.filter((route) => route === path || route.startsWith(`${path}/$`))).toEqual([]);
  }
});

test("the app keeps its own addresses and a signed-in person keeps the start page", () => {
  for (const path of [
    "/sign-in",
    "/p/shop",
    "/api/health",
    "/docs/nothing",
    "/constructor",
    "/vix",
  ]) {
    expect(ask(path)).toBeNull();
  }
  for (const name of ["better-auth.session_token", "__Secure-better-auth.session_token"]) {
    expect(ask("/", { headers: { cookie: `a=b; ${name}=x` } })).toBeNull();
    expect(ask("/features", { headers: { cookie: `${name}=x` } })).not.toBeNull();
  }
  expect(ask("/features", { method: "POST" })).toBeNull();
  expect(ask("/features/")?.status).toBe(200);
});

test("only the start page depends on who asks, so only it is not shared by caches", () => {
  expect(ask("/")?.headers.get("cache-control")).toBe("private, no-cache");
  expect(ask("/features")?.headers.get("cache-control")).toBe("public, max-age=300");
});

test("the way in follows who may sign up, and the operator's links are shown as text", async () => {
  expect(await read("/")).not.toContain("/sign-up");
  expect(await read("/", { ...SETTINGS, isOpenForSignUp: true })).toContain('href="/sign-up"');
  expect(await read("/")).toContain(
    '<a href="https://example.test/privacy">Privacy &amp; terms</a>',
  );
});

test("the site map and the lists for assistants name every page, and each has its Markdown", async () => {
  const [siteMap, robots, list, everything] = await Promise.all(
    ["/sitemap.xml", "/robots.txt", "/llms.txt", "/llms-full.txt"].map((path) => read(path)),
  );
  expect(robots).toContain(`Sitemap: ${ORIGIN}/sitemap.xml`);
  for (const page of PUBLIC_PAGES) {
    expect(siteMap).toContain(`<loc>${ORIGIN}${page.path}</loc>`);
    if (page.locale !== "en") continue;
    expect(list).toContain(`[${renderPage(page).title}](${ORIGIN}`);
    expect(everything).toContain(page.source.trim());
  }
  for (const [, address = ""] of (list ?? "").matchAll(/\]\(https:\/\/tessera\.test([^)]+)\)/g)) {
    expect(ask(address)?.headers.get("content-type")).toBe("text/markdown; charset=utf-8");
  }
});

test("the English and the Vietnamese page have the same sections and name each other", async () => {
  const translated = PUBLIC_PAGES.filter(({ locale }) => locale === "vi");
  expect(translated).toHaveLength(3);
  for (const page of translated) {
    const english = PUBLIC_PAGES.find(({ kind, locale }) => kind === page.kind && locale === "en");
    if (english === undefined) throw new Error(`${page.path} has no English page`);
    expect(renderPage(page).sections).toHaveLength(renderPage(english).sections.length);
    expect(await read(english.path)).toContain(`hreflang="vi" href="${ORIGIN}${page.path}"`);
    expect(await read(page.path)).toContain(`hreflang="en" href="${ORIGIN}${english.path}"`);
  }
});

test("every page has its picture for link previews, at the size that is expected", () => {
  for (const image of SHARE_IMAGES) {
    const [, data = ""] = (PICTURES[`../../../public${image}`] ?? "").split("base64,");
    const header = Uint8Array.from(atob(data.slice(0, 44)), (byte) => byte.charCodeAt(0));
    const size = new DataView(header.buffer);
    expect([size.getUint32(16), size.getUint32(20)], image).toEqual([1200, 630]);
  }
});
