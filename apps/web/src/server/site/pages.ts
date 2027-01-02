import type { Locale } from "~/i18n/text";
import api from "../../../../../docs/api.md?raw";
import cli from "../../../../../docs/cli.md?raw";
import deployCloudflare from "../../../../../docs/deploy-cloudflare.md?raw";
import gettingStarted from "../../../../../docs/getting-started.md?raw";
import mcp from "../../../../../docs/mcp.md?raw";
import react from "../../../../../docs/react.md?raw";
import selfHosting from "../../../../../docs/self-hosting.md?raw";
import featuresEn from "../../../content/en/features.md?raw";
import formatsEn from "../../../content/en/formats.md?raw";
import homeEn from "../../../content/en/home.md?raw";
import featuresVi from "../../../content/vi/features.md?raw";
import formatsVi from "../../../content/vi/formats.md?raw";
import homeVi from "../../../content/vi/home.md?raw";
import { type RenderedMarkdown, renderMarkdown } from "./markdown";

export const SOURCE_URL = "https://github.com/KiOnCloud/tessera";

const TOPICS = {
  home: { en: homeEn, vi: homeVi },
  features: { en: featuresEn, vi: featuresVi },
  formats: { en: formatsEn, vi: formatsVi },
} as const;
const DOCUMENTS: Readonly<Record<string, string>> = {
  "getting-started": gettingStarted,
  cli,
  api,
  mcp,
  react,
  "self-hosting": selfHosting,
  "deploy-cloudflare": deployCloudflare,
};

export type Topic = keyof typeof TOPICS;
export type PublicPage = {
  path: string;
  kind: Topic | "document";
  locale: Locale;
  source: string;
};

const pathOf = (topic: Topic, locale: Locale) => {
  const inLocale = locale === "en" ? "" : `/${locale}`;
  return topic === "home" ? inLocale || "/" : `${inLocale}/${topic}`;
};

function linkInDocument(address: string): string {
  if (/^(https?:|#|\/)/.test(address)) return address;
  const [file = "", anchor] = address.split("#");
  const name = file.replace(/\.md$/, "");
  const suffix = anchor === undefined ? "" : `#${anchor}`;
  if (Object.hasOwn(DOCUMENTS, name)) return `/docs/${name}${suffix}`;
  return `${new URL(file, `${SOURCE_URL}/blob/main/docs/`).href}${suffix}`;
}

const withPublicLinks = (source: string) =>
  source.replace(/\]\(([^)\s]+)\)/g, (_, address: string) => `](${linkInDocument(address)})`);

const topicPages = (Object.keys(TOPICS) as Topic[]).flatMap((topic) =>
  (Object.keys(TOPICS[topic]) as Locale[]).map(
    (locale): PublicPage => ({
      path: pathOf(topic, locale),
      kind: topic,
      locale,
      source: TOPICS[topic][locale],
    }),
  ),
);
const documentPages = Object.entries(DOCUMENTS).map(
  ([name, source]): PublicPage => ({
    path: `/docs/${name}`,
    kind: "document",
    locale: "en",
    source: withPublicLinks(source),
  }),
);

export const PUBLIC_PAGES: readonly PublicPage[] = [...topicPages, ...documentPages];
export const DOCUMENT_PAGES: readonly PublicPage[] = documentPages;

export const markdownPath = (path: string) =>
  path === "/" ? "/index.md" : `${path}${path === "/vi" ? "/index" : ""}.md`;

export function inOtherLanguages({ kind }: PublicPage): PublicPage[] {
  return kind === "document" ? [] : topicPages.filter((page) => page.kind === kind);
}

const rendered = new Map<string, RenderedMarkdown>();

export function renderPage({ path, source }: PublicPage): RenderedMarkdown {
  const known = rendered.get(path) ?? renderMarkdown(source);
  rendered.set(path, known);
  return known;
}
