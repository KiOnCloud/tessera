import { MAX_WEBSITE_LENGTH, readWebsite } from "~/server/website";

const MOST_STRINGS = 20;

export type PageRequest = {
  website: string;
  address: string;
  languages: readonly string[];
  strings: readonly { namespace: string; name: string }[];
};

const isText = (value: unknown): value is string =>
  typeof value === "string" && value !== "" && value.length <= 2000;

function namedIn(value: unknown): { namespace: string; name: string }[] {
  if (typeof value !== "object" || value === null) return [];
  const { namespace, key } = value as Record<string, unknown>;
  return isText(namespace) && isText(key) ? [{ namespace, name: key }] : [];
}

export function readPageRequest(origin: string, data: unknown): PageRequest | null {
  const website = origin.length > MAX_WEBSITE_LENGTH ? null : readWebsite(origin);
  if (website === null || typeof data !== "object" || data === null) return null;
  const { tessera, version, address, languages, strings } = data as Record<string, unknown>;
  if (tessera !== "edit" || version !== 1 || !isText(address)) return null;
  if (!Array.isArray(languages) || !Array.isArray(strings)) return null;
  const named = strings.slice(0, MOST_STRINGS).flatMap(namedIn);
  if (named.length === 0) return null;
  return { website, address, languages: languages.filter(isText), strings: named };
}

export function languageToEdit(
  asked: readonly string[],
  { sourceLang, languages }: { sourceLang: string; languages: readonly string[] },
): string {
  return asked.find((lang) => lang === sourceLang || languages.includes(lang)) ?? sourceLang;
}
