import { textIn } from "~/i18n/text";
import { escapeHtml } from "../html";
import { type Head, pageDocument, type SiteSettings, signUpLinks, tagged } from "./document";
import {
  DOCUMENT_PAGES,
  inOtherLanguages,
  markdownPath,
  PUBLIC_PAGES,
  type PublicPage,
  renderPage,
} from "./pages";
import { PRICING_PATHS } from "./pricing";

const HTML = "text/html; charset=utf-8";
const SIGNED_IN = /(^|[;\s])(__Secure-)?better-auth\.session_token=/;
const DOCUMENTS_PATH = "/docs";
const LANGUAGE_WORDS = [
  ["en", 4, "Hello"],
  ["vi", 1, "Xin chào"],
  ["ja", 2, "こんにちは"],
  ["fr", 5, "Bonjour"],
  ["es", 6, "Hola"],
  ["de", 3, "Hallo"],
] as const;

const answer = (body: string, type: string, isPersonal = false) =>
  new Response(body, {
    headers: {
      "content-type": type,
      "cache-control": isPersonal ? "private, no-cache" : "public, max-age=300",
      "content-security-policy": "frame-ancestors 'none'",
      "referrer-policy": "strict-origin-when-cross-origin",
      "x-content-type-options": "nosniff",
    },
  });

const shareImageOf = ({ kind, locale }: Pick<PublicPage, "kind" | "locale">) =>
  `/site/share-${kind}-${locale}.png`;

function headOf(page: PublicPage): Head {
  const { title, description } = renderPage(page);
  const { path, locale } = page;
  return {
    path,
    locale,
    title,
    description,
    shareImage: shareImageOf(page),
    alternates: inOtherLanguages(page),
    hasMarkdown: true,
  };
}

function homeBody(page: PublicPage, settings: SiteSettings): string {
  const { title, description, html } = renderPage(page);
  const t = textIn(page.locale);
  const words = LANGUAGE_WORDS.map(
    ([lang, tone, word]) => `<span lang="${lang}" data-tone="${tone}">${word}</span>`,
  ).join("");
  const afterLead = html.slice(html.indexOf("<h2"));
  return `<section class="site-hero"><div><h1>${escapeHtml(title)}</h1><p class="site-lead">${escapeHtml(description)}</p><p class="site-actions">${signUpLinks(page.locale, settings)}</p></div><div class="site-words" aria-hidden="true">${words}</div></section><img class="site-picture" src="/site/strings-board.png" alt="${escapeHtml(t("site.boardPicture"))}">${cards(afterLead)}`;
}

const cards = (html: string) =>
  `<div class="site-cards">${html
    .split(/(?=<h2 )/)
    .map((section) => `<section>${section}</section>`)
    .join("")}</div>`;

function topicBody(page: PublicPage): string {
  const { title, html } = renderPage(page);
  const at = html.indexOf("<h2");
  return `<h1>${escapeHtml(title)}</h1><div class="site-intro">${html.slice(0, at)}</div>${cards(html.slice(at))}`;
}

function documentBody(page: PublicPage): string {
  const t = textIn(page.locale);
  const { title, html, sections } = renderPage(page);
  const others = DOCUMENT_PAGES.map(
    (other) =>
      `<li><a href="${other.path}"${other.path === page.path ? ' aria-current="page"' : ""}>${escapeHtml(renderPage(other).title)}</a></li>`,
  );
  const onPage = sections.map(
    ({ id, title: name }) => tagged`<li><a href="#${id}">${name}</a></li>`,
  );
  return `<div class="site-doc"><nav aria-label="${escapeHtml(t("site.docs"))}"><ul>${others.join("")}</ul></nav><article><h1>${escapeHtml(title)}</h1><details class="site-contents"><summary>${escapeHtml(t("site.onThisPage"))}</summary><ul>${onPage.join("")}</ul></details>${html}</article></div>`;
}

function bodyOf(page: PublicPage, settings: SiteSettings): string {
  if (page.kind === "home") return homeBody(page, settings);
  return page.kind === "document" ? documentBody(page) : topicBody(page);
}

function documentList(settings: SiteSettings): string {
  const t = textIn("en");
  const items = DOCUMENT_PAGES.map((page) => {
    const { title, description } = renderPage(page);
    return `<section><h2><a href="${page.path}">${escapeHtml(title)}</a></h2><p>${escapeHtml(description)}</p></section>`;
  });
  const head: Head = {
    path: DOCUMENTS_PATH,
    locale: "en",
    title: t("site.docs"),
    description: t("site.docsLead"),
    shareImage: shareImageOf({ kind: "document", locale: "en" }),
    alternates: [],
    hasMarkdown: false,
  };
  const body = `<h1>${escapeHtml(head.title)}</h1><div class="site-intro"><p>${escapeHtml(head.description)}</p></div><div class="site-cards">${items.join("")}</div>`;
  return pageDocument(head, body, settings);
}

function siteMap({ origin, plans }: SiteSettings): string {
  const pricing = plans === null ? [] : PRICING_PATHS;
  const paths = [...PUBLIC_PAGES.map((page) => page.path), ...pricing, DOCUMENTS_PATH];
  const entries = paths.map((path) => tagged`<url><loc>${origin}${path}</loc></url>`);
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${entries.join("")}</urlset>\n`;
}

const robots = ({ origin }: SiteSettings) =>
  `User-agent: *\nDisallow: /api/\nDisallow: /p/\nDisallow: /live/\nDisallow: /invite/\nDisallow: /reset-password/\n\nSitemap: ${origin}/sitemap.xml\n`;

const ENGLISH_PAGES = PUBLIC_PAGES.filter(({ locale }) => locale === "en");

function listForAssistants({ origin }: SiteSettings): string {
  const line = (page: PublicPage) => {
    const { title, description } = renderPage(page);
    return `- [${title}](${origin}${markdownPath(page.path)}): ${description.replaceAll("\n", " ")}`;
  };
  const about = ENGLISH_PAGES.filter(({ kind }) => kind !== "document").map(line);
  const home = ENGLISH_PAGES.find(({ kind }) => kind === "home");
  const lead = home === undefined ? "" : renderPage(home).description;
  return `# Tessera\n\n> ${lead}\n\n## Product\n\n${about.join("\n")}\n\n## Docs\n\n${DOCUMENT_PAGES.map(line).join("\n")}\n`;
}

const everythingForAssistants = () =>
  ENGLISH_PAGES.map(({ source }) => source.trim()).join("\n\n---\n\n");

const plain = (type: string, body: string) => answer(body, `${type}; charset=utf-8`);

const FILES: Readonly<Record<string, (settings: SiteSettings) => Response>> = {
  [DOCUMENTS_PATH]: (settings) => answer(documentList(settings), HTML),
  "/sitemap.xml": (settings) => plain("application/xml", siteMap(settings)),
  "/robots.txt": (settings) => plain("text/plain", robots(settings)),
  "/llms.txt": (settings) => plain("text/plain", listForAssistants(settings)),
  "/llms-full.txt": () => plain("text/plain", everythingForAssistants()),
};

export const PUBLIC_PATHS: readonly string[] = [
  ...PUBLIC_PAGES.flatMap(({ path }) => [path, markdownPath(path)]),
  ...Object.keys(FILES),
];

export function answerPublicPage(request: Request, settings: SiteSettings): Response | null {
  if (request.method !== "GET" && request.method !== "HEAD") return null;
  const { pathname } = new URL(request.url);
  const path = pathname === "/" ? pathname : pathname.replace(/\/$/, "");
  if (path === "/" && SIGNED_IN.test(request.headers.get("cookie") ?? "")) return null;

  const file = Object.hasOwn(FILES, path) ? FILES[path] : undefined;
  if (file !== undefined) return file(settings);
  const page = PUBLIC_PAGES.find((known) => known.path === path);
  if (page !== undefined) {
    const html = pageDocument(headOf(page), bodyOf(page, settings), settings);
    return answer(html, HTML, path === "/");
  }
  const asMarkdown = PUBLIC_PAGES.find((known) => markdownPath(known.path) === path);
  return asMarkdown === undefined ? null : plain("text/markdown", asMarkdown.source);
}

export const SHARE_IMAGES: readonly string[] = [...new Set(PUBLIC_PAGES.map(shareImageOf))];
