import { fileAdapterFor } from "./file-adapters";
import { sameLanguage } from "./file-format";
import type { FormatId } from "./types";

export const LANG_SLOT = "{lang}";

const LANGUAGE_WITH_REGION = /^[a-z]{2,3}(?:[-_][a-z]{4})?(?:[-_](?:[a-z]{2}|\d{3}))?$/i;
const ANDROID_OLD_CODES: Record<string, string> = { he: "iw", id: "in", yi: "ji" };
const languageNames = new Intl.DisplayNames(["en"], { type: "language", fallback: "none" });

function isLanguage(part: string): boolean {
  if (!LANGUAGE_WITH_REGION.test(part)) return false;
  try {
    return languageNames.of(part.replaceAll("_", "-")) !== undefined;
  } catch {
    return false;
  }
}

function resourceQualifier(lang: string, oldCodes: Record<string, string>): string {
  const [language = lang, ...rest] = lang.split("-");
  const code = oldCodes[language] ?? language;
  const [region] = rest;
  if (region === undefined) return code;
  return rest.length === 1 && /^[a-z]{2}$/i.test(region)
    ? `${code}-r${region.toUpperCase()}`
    : `b+${[code, ...rest].join("+")}`;
}

export function languageInPath(format: FormatId, lang: string): string {
  if (format === "arb" || format === "properties") return lang.replaceAll("-", "_");
  if (format === "android-xml") return resourceQualifier(lang, ANDROID_OLD_CODES);
  if (format === "compose-xml") return resourceQualifier(lang, {});
  return lang;
}

const FILE_NAMES: Record<FormatId, string> = {
  "json-flat": `${LANG_SLOT}.json`,
  "json-nested": `${LANG_SLOT}.json`,
  arb: `app_${LANG_SLOT}.arb`,
  i18next: `${LANG_SLOT}.json`,
  yaml: `${LANG_SLOT}.yaml`,
  "yaml-flat": `${LANG_SLOT}.yaml`,
  "yaml-rails": `${LANG_SLOT}.yml`,
  properties: `messages_${LANG_SLOT}.properties`,
  resx: `Strings.${LANG_SLOT}.resx`,
  csv: "translations.csv",
  xlsx: "translations.xlsx",
  po: `${LANG_SLOT}.po`,
  xliff: `messages.${LANG_SLOT}.xlf`,
  "xliff-apple": `${LANG_SLOT}.xliff`,
  "android-xml": `values-${LANG_SLOT}/strings.xml`,
  "compose-xml": `values-${LANG_SLOT}/strings.xml`,
  "ios-strings": `${LANG_SLOT}.lproj/Localizable.strings`,
  "ios-stringsdict": `${LANG_SLOT}.lproj/Localizable.stringsdict`,
  xcstrings: "Localizable.xcstrings",
};

const SOURCE_FILE_NAMES: Partial<Record<FormatId, string>> = {
  properties: "messages.properties",
  resx: "Strings.resx",
  xliff: "messages.xlf",
  "android-xml": "values/strings.xml",
  "compose-xml": "values/strings.xml",
};

export function fileNameFor(format: FormatId, lang: string, sourceLang?: string): string {
  const isSource = sourceLang !== undefined && sameLanguage(lang, sourceLang);
  const pattern = (isSource ? SOURCE_FILE_NAMES[format] : undefined) ?? FILE_NAMES[format];
  return pattern.replaceAll(LANG_SLOT, languageInPath(format, lang));
}

export const holdsEveryLanguage = (format: FormatId) =>
  !FILE_NAMES[format].includes(LANG_SLOT) && fileAdapterFor(format).multilingual;

const joined = (...parts: string[]) => parts.filter((part) => part !== "").join("/");

function withoutLanguage(stem: string, sign: string): string {
  for (let at = stem.indexOf(sign); at > 0; at = stem.indexOf(sign, at + 1)) {
    if (isLanguage(stem.slice(at + 1))) return stem.slice(0, at);
  }
  return stem;
}

export function translationsBeside(source: string, format: FormatId): string {
  if (holdsEveryLanguage(format)) return source;
  const folders = source.split("/");
  const file = folders.pop() ?? source;
  const directory = folders.join("/");
  const dot = file.lastIndexOf(".");
  const stem = dot > 0 ? file.slice(0, dot) : file;
  const extension = dot > 0 ? file.slice(dot) : "";

  if (format === "arb") return joined(directory, `app_${LANG_SLOT}.arb`);
  if (format === "android-xml" || format === "compose-xml") {
    return joined(...folders.slice(0, -1), `values-${LANG_SLOT}`, file);
  }
  if (format === "ios-strings" || format === "ios-stringsdict") {
    return joined(...folders.slice(0, -1), `${LANG_SLOT}.lproj`, file);
  }
  if (format === "properties") {
    return joined(directory, `${withoutLanguage(stem, "_")}_${LANG_SLOT}${extension}`);
  }
  if (format === "resx" || (format === "xliff" && !isLanguage(stem))) {
    return joined(directory, `${withoutLanguage(stem, ".")}.${LANG_SLOT}${extension}`);
  }
  if (format === "po") return joined(directory, `${LANG_SLOT}.po`);
  if (!isLanguage(stem) && isLanguage(folders.at(-1) ?? "")) {
    return joined(...folders.slice(0, -1), LANG_SLOT, file);
  }
  return joined(directory, `${LANG_SLOT}${extension || ".json"}`);
}
