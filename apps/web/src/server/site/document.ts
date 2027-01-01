import { LOCALE_NAMES, type Locale, textIn } from "~/i18n/text";
import appCss from "~/styles/app.css?url";
import siteCss from "~/styles/site.css?raw";
import tokensCss from "~/styles/tokens.css?url";
import { APPLY_THEME } from "~/theme-script";
import { escapeHtml } from "../html";
import { markdownPath, SOURCE_URL } from "./pages";

export type SiteLink = { label: string; url: string };
export type SiteSettings = {
  origin: string;
  isOpenForSignUp: boolean;
  links: readonly SiteLink[];
};
export type Head = {
  path: string;
  locale: Locale;
  title: string;
  description: string;
  shareImage: string;
  alternates: readonly { path: string; locale: Locale }[];
  hasMarkdown: boolean;
};

const MARK = `<svg class="brand-mark" width="28" height="28" viewBox="0 0 28 28" aria-hidden="true"><rect x="1" y="1" width="12" height="12" rx="4" fill="var(--color-language-1)"/><rect x="15" y="1" width="12" height="12" rx="4" fill="var(--color-language-2)"/><rect x="1" y="15" width="12" height="12" rx="4" fill="var(--color-language-3)"/><rect x="16" y="16" width="10" height="10" rx="3" fill="none" stroke="var(--color-language-4)" stroke-width="2" stroke-dasharray="3 3"/></svg>`;

export const tagged = (strings: TemplateStringsArray, ...values: readonly string[]): string =>
  strings.reduce((html, part, index) => `${html}${escapeHtml(values[index - 1] ?? "")}${part}`);

export const localPath = (path: string, locale: Locale) =>
  locale === "en" ? path : path === "/" ? `/${locale}` : `/${locale}${path}`;

const meta = (attribute: "name" | "property", name: string, content: string) =>
  `<meta ${attribute}="${name}"${tagged` content="${content}">`}`;

function headOf(head: Head, { origin }: SiteSettings): string {
  const { path, locale, title, description, alternates, hasMarkdown } = head;
  const fullTitle = title.includes("Tessera") ? title : `${title} · Tessera`;
  const url = `${origin}${path}`;
  const image = `${origin}${head.shareImage}`;
  return [
    '<meta charset="utf-8">',
    '<meta name="viewport" content="width=device-width, initial-scale=1">',
    tagged`<title>${fullTitle}</title>`,
    meta("name", "description", description),
    tagged`<link rel="canonical" href="${url}">`,
    ...alternates.map(
      (other) =>
        tagged`<link rel="alternate" hreflang="${other.locale}" href="${origin}${other.path}">`,
    ),
    hasMarkdown
      ? tagged`<link rel="alternate" type="text/markdown" href="${origin}${markdownPath(path)}">`
      : "",
    meta("property", "og:type", "website"),
    meta("property", "og:site_name", "Tessera"),
    meta("property", "og:locale", locale),
    meta("property", "og:title", title),
    meta("property", "og:description", description),
    meta("property", "og:url", url),
    meta("property", "og:image", image),
    meta("name", "twitter:card", "summary_large_image"),
    tagged`<link rel="stylesheet" href="${tokensCss}">`,
    tagged`<link rel="stylesheet" href="${appCss}">`,
    `<style>${siteCss}</style>`,
    `<script>${APPLY_THEME}</script>`,
  ].join("");
}

export function signUpLinks(locale: Locale, { isOpenForSignUp }: SiteSettings): string {
  const t = textIn(locale);
  const signIn = (look: string) =>
    `<a class="btn${look}" href="/sign-in">${escapeHtml(t("site.signIn"))}</a>`;
  if (!isOpenForSignUp) return signIn(" btn-primary");
  return `${signIn("")}<a class="btn btn-primary" href="/sign-up">${escapeHtml(t("site.signUp"))}</a>`;
}

function topOf({ path, locale, alternates }: Head, settings: SiteSettings): string {
  const t = textIn(locale);
  const places = [
    [localPath("/features", locale), t("site.features")],
    [localPath("/formats", locale), t("site.formats")],
    ["/docs", t("site.docs")],
  ] as const;
  const links = places.map(
    ([to, label]) =>
      `<a href="${to}"${to === path ? ' aria-current="page"' : ""}>${escapeHtml(label)}</a>`,
  );
  const languages = alternates
    .filter((other) => other.locale !== locale)
    .map(
      (other) =>
        `<a href="${other.path}" hreflang="${other.locale}" lang="${other.locale}">${LOCALE_NAMES[other.locale]}</a>`,
    );
  return `<header class="site-top"><a class="brand" href="${localPath("/", locale)}">${MARK}Tessera</a><nav aria-label="${escapeHtml(t("site.pages"))}">${[...links, ...languages].join("")}</nav><div class="site-actions">${signUpLinks(locale, settings)}</div></header>`;
}

function footOf(locale: Locale, { links }: SiteSettings): string {
  const t = textIn(locale);
  const all = [{ label: t("site.source"), url: SOURCE_URL }, ...links];
  return `<footer class="site-foot">${all
    .map(({ label, url }) => tagged`<a href="${url}">${label}</a>`)
    .join("")}</footer>`;
}

export function pageDocument(head: Head, body: string, settings: SiteSettings): string {
  return `<!doctype html><html lang="${head.locale}"><head>${headOf(head, settings)}</head><body class="site">${topOf(head, settings)}<main>${body}</main>${footOf(head.locale, settings)}</body></html>`;
}
