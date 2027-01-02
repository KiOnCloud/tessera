import { expect, test } from "vitest";
import { detectFileFormat } from "./detect";
import { fileAdapterFor, MOST_SPECIFIC_FIRST } from "./file-adapters";
import { FORMAT_IDS, FORMAT_NAMES, type FormatId, isFormatId } from "./types";

const ANDROID = '<resources><string name="a">Don\\\'t</string></resources>';
const COMPOSE = '<resources><string name="a">Don\'t</string></resources>';
const PLAIN_RESOURCES = '<resources><string name="a">Yes</string></resources>';
const PLIST =
  '<plist version="1.0"><dict><key>a</key><dict><key>NSStringFormatSpecTypeKey</key><string>NSStringPluralRuleType</string></dict></dict></plist>';
const xliffOf = (original: string) =>
  `<xliff version="1.2"><file original="${original}" source-language="en" target-language="vi"><body/></file></xliff>`;

test.each<[FormatId, string, string]>([
  ["json-flat", "en.json", '{"a.b": "x"}'],
  ["json-flat", "en.json", "{}"],
  ["json-nested", "en.json", '{"a": {"b": "x"}}'],
  ["arb", "en.json", '{"@@locale": "en", "a": "x"}'],
  ["i18next", "en.json", '{"a": "Hi {{name}}"}'],
  ["i18next", "en.json", '{"a": {"n_one": "1", "n_other": "2"}}'],
  ["i18next", "en.json", '{"a": "See $t(b)", "b.c": "x"}'],
  ["json-flat", "en.json", '{"a.b": "Hi {{name}}"}'],
  ["json-flat", "en.json", '{"n_other": "2"}'],
  ["json-flat", "en.json", '{"a": "{n, plural, other {{name}}}"}'],
  ["xcstrings", "Localizable.xcstrings", '{"sourceLanguage": "en", "strings": {}}'],
  ["xcstrings", "catalog.json", '{"sourceLanguage": "en", "strings": {}, "version": "1.0"}'],
  ["yaml", "en.yaml", "a:\n  b: x\n"],
  ["yaml", "en.yml", "a: x\n"],
  ["yaml-flat", "en.yml", "a.b: x\n"],
  ["yaml-rails", "en.yml", "en:\n  a: x\n"],
  ["yaml", "en.yml", "no:\n  a: x\nnav:\n  b: y\n"],
  ["yaml-rails", "texts", "pt-BR:\n  a: x\n"],
  ["properties", "messages.properties", "anything"],
  ["properties", "messages", "a.b = x\n# note\nc=d\n"],
  ["resx", "Resources.resx", "<root/>"],
  [
    "resx",
    "Resources.xml",
    '<root><resheader name="version"><value>2.0</value></resheader></root>',
  ],
  ["csv", "texts.csv", "anything"],
  ["csv", "export.txt", "key,en,vi\na,x,y\n"],
  ["csv", "export", "Key;Description;Text\na;;x\n"],
  ["po", "vi.po", ""],
  ["po", "messages.pot", 'msgid "a"\nmsgstr ""\n'],
  ["po", "messages", 'msgid "a"\nmsgstr ""\n'],
  ["xliff", "vi.xlf", xliffOf("messages")],
  ["xliff-apple", "vi.xliff", xliffOf("App/Localizable.strings")],
  ["xliff", "vi.xml", xliffOf("messages")],
  ["android-xml", "values/strings.xml", ANDROID],
  ["android-xml", "strings.xml", PLAIN_RESOURCES],
  ["compose-xml", "strings.xml", COMPOSE],
  ["compose-xml", "composeResources/values/strings.xml", PLAIN_RESOURCES],
  ["ios-strings", "Localizable.strings", ""],
  ["ios-strings", "texts", '/* note */\n"a" = "x";\n'],
  ["ios-stringsdict", "Localizable.stringsdict", "<plist><dict/></plist>"],
  ["ios-stringsdict", "plurals.xml", PLIST],
])("%s is recognised in %j with %j", (format, filename, text) => {
  expect(detectFileFormat(text, filename)).toBe(format);
});

test.each([
  ["en.json", "not json"],
  ["en.json", '["a"]'],
  ["strings.xml", "<resources>"],
  ["layout.xml", "<LinearLayout/>"],
  ["en.yaml", "a: [unclosed"],
  ["readme.md", "a: b"],
  ["notes.txt", "Just a sentence."],
  ["book.xlsx", "text"],
])("%s with %j is not recognised", (filename, text) => {
  expect(detectFileFormat(text, filename)).toBeNull();
});

test("bytes are recognised as their text is", () => {
  const bytes = new TextEncoder().encode('"a" = "x";\n');
  expect(detectFileFormat(bytes, "Localizable.strings")).toBe("ios-strings");
});

test("every format has one adapter and a name", () => {
  expect(MOST_SPECIFIC_FIRST.map((adapter) => adapter.id).sort()).toEqual([...FORMAT_IDS].sort());
  for (const id of FORMAT_IDS) {
    expect(fileAdapterFor(id).id).toBe(id);
    expect(FORMAT_NAMES[id]).not.toBe("");
  }
  expect(isFormatId("po")).toBe(true);
  expect(isFormatId("toString")).toBe(false);
});
