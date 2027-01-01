import { expect, test } from "vitest";
import { fileAdapterFor } from "./file-adapters";
import type { FormatId } from "./types";

const FILES = {
  en: "{count, plural, one {# file} other {# files}}",
  vi: "{count, plural, other {# tệp}}",
  pl: "{count, plural, one {# plik} few {# pliki} many {# plików} other {# pliku}}",
  ar: "{count, plural, zero {لا ملفات} one {ملف} two {ملفان} few {# ملفات} many {# ملفًا} other {# ملف}}",
};

const create = (id: FormatId, lang: string, text: string, name = "files") =>
  fileAdapterFor(id).create([{ name, text }], { lang });

const formsIn = (id: FormatId, lang: keyof typeof FILES, pattern: RegExp) => {
  const { data, losses } = create(id, lang, FILES[lang]);
  expect(losses.filter((loss) => loss.effect === "left-out")).toEqual([]);
  return [...String(data).matchAll(pattern)].map(([, form, text]) => `${form}: ${text}`);
};

const ANDROID_FORM = /quantity="(\w+)">([^<]*)</g;
const JSON_FORM = /"files_(\w+)": "([^"]*)"/g;
const YAML_FORM = /^ {4}(\w+): "?([^"\n]*)"?$/gm;
const PLIST_FORM = /<key>(zero|one|two|few|many|other)<\/key>\s*<string>([^<]*)</g;
const CATALOG_FORM = /"(\w+)" : \{\s*"stringUnit" : \{\s*"state" : "\w+",\s*"value" : "([^"]*)"/g;
const GETTEXT_FORM = /msgstr\[(\d)\] "([^"]*)"/g;

test("English", () => {
  const printf = ["one: %d file", "other: %d files"];
  expect(formsIn("android-xml", "en", ANDROID_FORM)).toEqual(printf);
  expect(formsIn("compose-xml", "en", ANDROID_FORM)).toEqual([
    "one: %1$d file",
    "other: %1$d files",
  ]);
  expect(formsIn("i18next", "en", JSON_FORM)).toEqual([
    "one: {{count}} file",
    "other: {{count}} files",
  ]);
  expect(formsIn("yaml-rails", "en", YAML_FORM)).toEqual([
    "one: %{count} file",
    "other: %{count} files",
  ]);
  expect(formsIn("ios-stringsdict", "en", PLIST_FORM)).toEqual([
    "one: %lld file",
    "other: %lld files",
  ]);
  expect(formsIn("xcstrings", "en", CATALOG_FORM)).toEqual(["one: %lld file", "other: %lld files"]);
  expect(formsIn("po", "en", GETTEXT_FORM)).toEqual(["0: %d file", "1: %d files"]);
});

test("Vietnamese has one form", () => {
  expect(formsIn("android-xml", "vi", ANDROID_FORM)).toEqual(["other: %d tệp"]);
  expect(formsIn("i18next", "vi", JSON_FORM)).toEqual(["other: {{count}} tệp"]);
  expect(formsIn("yaml-rails", "vi", YAML_FORM)).toEqual(["other: %{count} tệp"]);
  expect(formsIn("ios-stringsdict", "vi", PLIST_FORM)).toEqual(["other: %lld tệp"]);
  expect(formsIn("xcstrings", "vi", CATALOG_FORM)).toEqual(["other: %lld tệp"]);
  expect(formsIn("po", "vi", GETTEXT_FORM)).toEqual(["0: %d tệp"]);
});

test("Polish has one, few and many, and a form for fractions that gettext lacks", () => {
  const forms = ["one: %d plik", "few: %d pliki", "many: %d plików", "other: %d pliku"];
  expect(formsIn("android-xml", "pl", ANDROID_FORM)).toEqual(forms);
  expect(formsIn("i18next", "pl", JSON_FORM)).toEqual(
    forms.map((form) => form.replace("%d", "{{count}}")),
  );
  expect(formsIn("yaml-rails", "pl", YAML_FORM)).toEqual(
    forms.map((form) => form.replace("%d", "%{count}")),
  );
  expect(formsIn("ios-stringsdict", "pl", PLIST_FORM)).toEqual(
    forms.map((form) => form.replace("%d", "%lld")),
  );
  expect(formsIn("po", "pl", GETTEXT_FORM)).toEqual(["0: %d plik", "1: %d pliki", "2: %d plików"]);
  const { data, losses } = create("po", "pl", FILES.pl);
  expect(String(data)).toContain("nplurals=3;");
  expect(losses).toEqual([
    {
      name: "files",
      effect: "altered",
      reason:
        "has a form that only fractions or very large numbers use, which gettext has no place for",
    },
  ]);
});

test("Arabic has all six", () => {
  const forms = [
    "zero: لا ملفات",
    "one: ملف",
    "two: ملفان",
    "few: %d ملفات",
    "many: %d ملفًا",
    "other: %d ملف",
  ];
  expect(formsIn("android-xml", "ar", ANDROID_FORM)).toEqual(forms);
  expect(formsIn("i18next", "ar", JSON_FORM)).toEqual(
    forms.map((form) => form.replace("%d", "{{count}}")),
  );
  expect(formsIn("yaml-rails", "ar", YAML_FORM)).toEqual(
    forms.map((form) => form.replace("%d", "%{count}")),
  );
  expect(formsIn("ios-stringsdict", "ar", PLIST_FORM)).toEqual(
    forms.map((form) => form.replace("%d", "%lld")),
  );
  expect(formsIn("po", "ar", GETTEXT_FORM)).toEqual(
    forms.map((form, index) => `${index}:${form.slice(form.indexOf(":") + 1)}`),
  );
  expect(String(create("po", "ar", FILES.ar).data)).toContain("nplurals=6;");
});

const NATIVE: FormatId[] = [
  "android-xml",
  "compose-xml",
  "i18next",
  "yaml-rails",
  "ios-stringsdict",
  "xcstrings",
  "xliff-apple",
  "po",
];

test.each(NATIVE)("%s reports what ICU can say and it cannot", (id) => {
  for (const text of [
    "{who, select, she {her} other {their}}",
    "{count, plural, offset:1 one {you} other {you and #}}",
    "{count, plural, =7 {lucky} one {#} other {#}}",
  ]) {
    const { losses } = create(id, "en", text);
    expect(losses).toHaveLength(1);
    expect(losses[0]?.effect).toBe("left-out");
  }
});

test.each(NATIVE)("%s never turns a number into text beside a text that looks like one", (id) => {
  for (const text of [
    "{count, plural, one {#} other {#%d}}",
    "{count, plural, one {%i} other {#}}",
  ]) {
    const { data, losses } = create(id, "en", text);
    if (losses.length > 0) {
      expect(losses.map((loss) => loss.effect)).toEqual(["left-out"]);
    } else {
      expect(fileAdapterFor(id).read(data, { lang: "en" }).entries[0]?.text).toBe(text);
    }
  }
});

test.each(NATIVE)("%s tells when a typed %%d is read back as the number", (id) => {
  const text = "{count, plural, one {%d file} other {# files}}";
  const { data, losses } = create(id, "en", text);
  const read = fileAdapterFor(id).read(data, { lang: "en" }).entries[0]?.text;
  expect(losses).toHaveLength(read === text ? 0 : 1);
});

test.each(["android-xml", "compose-xml", "po"] as const)(
  "%s keeps a plural whose number is typed as %%d, and reports it",
  (id) => {
    const text = "{count, plural, one {%d file} other {%d files}}";
    const { data, losses } = create(id, "en", text);
    expect(losses.map((loss) => loss.effect)).toEqual(["altered"]);
    expect(fileAdapterFor(id).read(data, { lang: "en" }).entries[0]?.text).toBe(
      "{count, plural, one {# file} other {# files}}",
    );
  },
);

test.each(NATIVE)("%s keeps the text around a plural", (id) => {
  const { data, losses } = create(
    id,
    "en",
    "You have {count, plural, one {# file} other {# files}}!",
  );
  expect(losses).toEqual([]);
  const text = fileAdapterFor(id).read(data, { lang: "en" }).entries[0]?.text;
  expect(text).toMatch(/one \{You have # file!\} other \{You have # files!\}|^You have \{/);
});

test.each(["i18next", "yaml-rails", "ios-stringsdict", "xcstrings"] as const)(
  "%s holds a text for exactly zero where the language has no such form",
  (id) => {
    const text = "{count, plural, =0 {No files} one {# file} other {# files}}";
    const { data, losses } = create(id, "en", text);
    expect(losses).toEqual([]);
    expect(fileAdapterFor(id).read(data, { lang: "en" }).entries[0]?.text).toBe(text);
  },
);

test.each(NATIVE)("%s tells when the name of the number changes", (id) => {
  const text = "{total, plural, one {# file} other {# files}}";
  const { data, losses } = create(id, "en", text);
  const read = fileAdapterFor(id).read(data, { lang: "en" }).entries[0]?.text;
  if (read === text) {
    expect(losses).toEqual([]);
  } else {
    expect(losses).toEqual([
      {
        name: "files",
        effect: "altered",
        reason: "counts by {total}, and the file reads back as {count}",
      },
    ]);
  }
});

test("i18next holds ordinals", () => {
  const text = "{count, selectordinal, one {#st} two {#nd} few {#rd} other {#th}}";
  const { data, losses } = create("i18next", "en", text, "place");
  expect(losses).toEqual([]);
  expect(String(data)).toContain('"place_ordinal_few": "{{count}}rd"');
  expect(fileAdapterFor("i18next").read(data, { lang: "en" }).entries).toEqual([
    { name: "place", text },
  ]);
});
