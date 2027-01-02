import { expect, test } from "vitest";
import { fileAdapterFor } from "./file-adapters";
import { fileNameFor, languageInPath, translationsBeside } from "./file-names";
import { FORMAT_IDS, type FormatId } from "./types";

test.each([
  ["json-flat", "pt-BR", "pt-BR.json"],
  ["json-nested", "vi", "vi.json"],
  ["arb", "pt-BR", "app_pt_BR.arb"],
  ["properties", "pt-BR", "messages_pt_BR.properties"],
  ["properties", "en", "messages.properties"],
  ["resx", "vi", "Strings.vi.resx"],
  ["resx", "en", "Strings.resx"],
  ["xliff", "vi", "messages.vi.xlf"],
  ["xliff", "en", "messages.xlf"],
  ["android-xml", "pt-BR", "values-pt-rBR/strings.xml"],
  ["android-xml", "en", "values/strings.xml"],
  ["ios-strings", "zh-Hant", "zh-Hant.lproj/Localizable.strings"],
  ["yaml-rails", "vi", "vi.yml"],
  ["xcstrings", "vi", "Localizable.xcstrings"],
  ["csv", "vi", "translations.csv"],
] satisfies [FormatId, string, string][])("a %s file for %s is named %s", (format, lang, name) => {
  expect(fileNameFor(format, lang, "en")).toBe(name);
});

test.each([
  ["vi", "vi", "vi"],
  ["pt-BR", "pt-rBR", "pt-rBR"],
  ["zh-Hant", "b+zh+Hant", "b+zh+Hant"],
  ["zh-Hant-TW", "b+zh+Hant+TW", "b+zh+Hant+TW"],
  ["es-419", "b+es+419", "b+es+419"],
  ["he", "iw", "he"],
  ["id-ID", "in-rID", "id-rID"],
])("Android keeps %s in values-%s and Compose in values-%s", (lang, android, compose) => {
  expect(languageInPath("android-xml", lang)).toBe(android);
  expect(languageInPath("compose-xml", lang)).toBe(compose);
});

test.each([
  ["locales/en.json", "json-flat", "locales/{lang}.json"],
  ["source.json", "json-flat", "{lang}.json"],
  ["public/locales/en/checkout.json", "i18next", "public/locales/{lang}/checkout.json"],
  ["lib/l10n/app_en.arb", "arb", "lib/l10n/app_{lang}.arb"],
  ["config/locales/en.yml", "yaml-rails", "config/locales/{lang}.yml"],
  [
    "src/main/resources/messages.properties",
    "properties",
    "src/main/resources/messages_{lang}.properties",
  ],
  ["res/my_app_en_US.properties", "properties", "res/my_app_{lang}.properties"],
  ["Resources/Strings.resx", "resx", "Resources/Strings.{lang}.resx"],
  ["Resources/Strings.en.resx", "resx", "Resources/Strings.{lang}.resx"],
  ["src/locale/messages.xlf", "xliff", "src/locale/messages.{lang}.xlf"],
  ["xliff/en.xliff", "xliff-apple", "xliff/{lang}.xliff"],
  ["po/messages.pot", "po", "po/{lang}.po"],
  [
    "app/src/main/res/values/strings.xml",
    "android-xml",
    "app/src/main/res/values-{lang}/strings.xml",
  ],
  ["en.lproj/Localizable.strings", "ios-strings", "{lang}.lproj/Localizable.strings"],
  ["App/Localizable.xcstrings", "xcstrings", "App/Localizable.xcstrings"],
  ["locales/translations.csv", "csv", "locales/translations.csv"],
] satisfies [string, FormatId, string][])(
  "the translations of %s (%s) go to %s",
  (source, format, pattern) => {
    expect(translationsBeside(source, format)).toBe(pattern);
  },
);

test.each(FORMAT_IDS)("an exported %s file has an extension its adapter knows", (format) => {
  const { extension } = fileAdapterFor(format);
  const known = { "yaml-rails": "yml", xliff: "xlf" }[format as string] ?? extension;
  expect(fileNameFor(format, "vi", "en").endsWith(`.${known}`)).toBe(true);
});
