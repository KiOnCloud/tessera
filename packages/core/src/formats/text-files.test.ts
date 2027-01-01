import { expect, test } from "vitest";
import { fileAdapterFor } from "./file-adapters";
import { pluralRuleFor } from "./po-plural-rules";

const po = fileAdapterFor("po");
const properties = fileAdapterFor("properties");
const header = (rule: string) =>
  `msgid ""\nmsgstr ""\n"Content-Type: text/plain; charset=UTF-8\\n"\n"Plural-Forms: ${rule}\\n"\n\n`;
const FILES = 'msgid "%d file"\nmsgid_plural "%d files"\n';

test("the formula in a PO file decides which form is for which number", () => {
  const file = `${header("nplurals=2; plural=n>1;")}${FILES}msgstr[0] "%d fichier"\nmsgstr[1] "%d fichiers"\n`;
  expect(po.read(file, { lang: "fr" }).entries[0]?.text).toBe(
    "{count, plural, one {# fichier} other {# fichiers}}",
  );
  expect(po.read(file, { lang: "en" }).entries[0]?.text).toBe(
    "{count, plural, =0 {# fichier} one {# fichier} other {# fichiers}}",
  );
});

test.each([
  "nplurals=2; plural=n/0;",
  "nplurals=2; plural=2;",
  "nplurals=2; plural=(n",
  "nplurals=2; plural=process.exit();",
  `nplurals=2; plural=${"(".repeat(700)}n${")".repeat(700)};`,
  "nplurals=2",
])("a broken formula is reported and never run: %s", (rule) => {
  const file = `${header(rule)}${FILES}msgstr[0] "a"\nmsgstr[1] "b"\n\nmsgid "x"\nmsgstr "y"\n`;
  const { entries, losses } = po.read(file, { lang: "en" });
  expect(entries).toEqual([{ name: "x", text: "y" }]);
  expect(losses).toEqual([
    {
      name: "%d file",
      effect: "left-out",
      reason: "has plurals, and the Plural-Forms of the file are broken",
    },
  ]);
});

test("every language with plural rules has a formula for gettext", () => {
  const letters = [..."abcdefghijklmnopqrstuvwxyz"];
  const tags = letters.flatMap((first) =>
    letters.flatMap((second) => ["", ...letters].map((third) => first + second + third)),
  );
  const supported = Intl.PluralRules.supportedLocalesOf(tags);
  expect(supported.length).toBeGreaterThan(100);
  for (const lang of supported) {
    const rule = pluralRuleFor(lang);
    const rules = new Intl.PluralRules(lang);
    const categoryOfForm = new Map<number, string>();
    for (let number = 0; number <= 200; number++) {
      const index = rule.indexOf(number);
      const category = categoryOfForm.get(index) ?? rules.select(number);
      categoryOfForm.set(index, category);
      expect([lang, number, rules.select(number)]).toEqual([lang, number, category]);
    }
  }
});

test("translating a fuzzy entry confirms it and keeps its other flags", () => {
  const file = '#, fuzzy, c-format\nmsgid "a %s"\nmsgstr "b %s"\n';
  expect(po.merge(file, [{ name: "a %s", text: "b %s" }], { lang: "vi" }).data).toBe(
    '#, c-format\nmsgid "a %s"\nmsgstr "b %s"\n',
  );
});

test("a PO file without Plural-Forms gains them with its first plural", () => {
  const file = `msgid ""\nmsgstr ""\n"Language: pl\\n"\n\n${FILES}msgstr[0] ""\nmsgstr[1] ""\n\n#~ msgid "old"\n#~ msgstr "stary"\n`;
  const text = "{count, plural, one {# plik} few {# pliki} many {# plików} other {# plików}}";
  const merged = po.merge(
    file,
    [
      { name: "%d file", text },
      { name: "menu\u2404Open", text: "Otwórz", context: "A verb" },
    ],
    { lang: "pl" },
  );
  expect(merged.losses).toEqual([]);
  expect(merged.data).toContain('"Language: pl\\n"\n"Plural-Forms: nplurals=3;');
  expect(merged.data).toContain(
    'msgstr[2] "%d plików"\n\n#. A verb\nmsgctxt "menu"\nmsgid "Open"\nmsgstr "Otwórz"\n\n#~ msgid',
  );
  expect(po.read(merged.data, { lang: "pl" }).entries.map((entry) => entry.text)).toEqual([
    text,
    "Otwórz",
  ]);
});

test("a PO file keeps the names of its placeholders", () => {
  const file = `${header("nplurals=2; plural=(n != 1);")}msgid "%(count)d file"\nmsgid_plural "%(count)d files"\nmsgstr[0] ""\nmsgstr[1] ""\n\nmsgid "{count} day"\nmsgid_plural "{count} days"\nmsgstr[0] ""\nmsgstr[1] ""\n`;
  const merged = po.merge(
    file,
    [
      { name: "%(count)d file", text: "{count, plural, one {# a} other {# b}}" },
      { name: "{count} day", text: "{count, plural, one {# c} other {# d}}" },
    ],
    { lang: "en" },
  );
  expect(merged.losses).toEqual([]);
  expect([...String(merged.data).matchAll(/msgstr\[\d\] "(.*)"/g)].map(([, text]) => text)).toEqual(
    ["%(count)d a", "%(count)d b", "{count} c", "{count} d"],
  );
});

test("a .properties file is read by the rules of Java", () => {
  const file =
    "! note\na b\nc\\:d : e\\\n   f\n# one\n\n# two\n  g\\u0068=\\ i\\tj\\z\nempty\nlast=\\\n";
  expect(properties.read(file, { lang: "en" }).entries).toEqual([
    { name: "a", text: "b", context: "note" },
    { name: "c:d", text: "ef" },
    { name: "gh", text: " i\tjz", context: "two" },
    { name: "empty", text: "" },
    { name: "last", text: "" },
  ]);
});

test("a Latin-1 .properties file stays readable for old Java", () => {
  const file = Uint8Array.from([..."a=\u00e9\n"].map((character) => character.charCodeAt(0)));
  const { data } = properties.merge(file, [{ name: "b", text: "é ế" }], { lang: "vi" });
  expect(data).toEqual(
    Uint8Array.from(
      [..."a=\u00e9\nb=\\u00E9 \\u1EBF\n"].map((character) => character.charCodeAt(0)),
    ),
  );
});

test("a new .properties file is UTF-8 without escapes", () => {
  const { data } = properties.create([{ name: "a b", text: " ế\n", context: "Two\nlines" }], {
    lang: "vi",
  });
  expect(data).toBe("# Two\n# lines\na\\ b=\\ ế\\n\n");
});

test("a number that the formula of a PO file sends to no form is reported", () => {
  const text = "{count, plural, =1000 {a thousand} one {# file} other {# files}}";
  const file = `${header("nplurals=2; plural=n==1000 ? 5 : n!=1;")}${FILES}msgstr[0] "a"\nmsgstr[1] "b"\n`;
  const { data, losses } = po.merge(file, [{ name: "%d file", text }], { lang: "en" });
  expect(data).toBe(file);
  expect(losses).toEqual([
    {
      name: "%d file",
      effect: "left-out",
      reason: "has a form for 1000, which the Plural-Forms of the file leave out",
    },
  ]);
});
