import { expect, test } from "vitest";
import { fileAdapterFor, MOST_SPECIFIC_FIRST } from "./file-adapters";
import { FormatError, type FormatId, MAX_FILE_BYTES } from "./types";

const options = { lang: "en", sourceLang: "en" };

const readMessage = (id: FormatId, file: string | Uint8Array): string => {
  try {
    fileAdapterFor(id).read(file, options);
  } catch (error) {
    expect(error).toBeInstanceOf(FormatError);
    return error instanceof Error ? error.message : "";
  }
  return "the file was accepted";
};

const XML_FORMATS = [
  "resx",
  "xliff",
  "xliff-apple",
  "android-xml",
  "compose-xml",
  "ios-stringsdict",
] as const;

const BILLION_LAUGHS =
  '<?xml version="1.0"?>\n<!DOCTYPE a [<!ENTITY b "c"><!ENTITY d "&b;&b;">]>\n<resources>&d;</resources>';
const APPLE =
  '<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd"';

test.each(XML_FORMATS)("%s refuses a document type with entities", (id) => {
  expect(readMessage(id, BILLION_LAUGHS)).toMatch(/^Line 2, column 1: .*DOCTYPE/);
  expect(readMessage(id, '<!DOCTYPE root SYSTEM "file:///etc/passwd"><root/>')).toMatch(/DOCTYPE/);
  expect(readMessage(id, "<!doctype html><root/>")).toMatch(/^Line 1, column 1: /);
  expect(readMessage(id, `${APPLE} [<!ENTITY a "b">]><plist/>`)).toMatch(/DOCTYPE/);
  expect(fileAdapterFor(id).detect(BILLION_LAUGHS, "values/strings.xml")).toBe(false);
});

test("the document type that Apple puts in every property list is taken in .stringsdict only", () => {
  const file = `${APPLE}><plist version="1.0"><dict/></plist>`;
  expect(fileAdapterFor("ios-stringsdict").read(file, options).entries).toEqual([]);
  expect(readMessage("android-xml", file)).toMatch(/DOCTYPE/);
});

test.each<[FormatId, string, RegExp]>([
  ["json-flat", '{\n  "a": x\n}', /line 2/i],
  ["json-nested", '{"a": {"b" 1}}', /line 1/i],
  ["arb", '{\n"a": "b",,\n}', /line 2/i],
  ["i18next", '{\n\n"a": "b"', /line 3/i],
  ["xcstrings", '{\n"sourceLanguage": "en",\n"strings": {"a": {}', /line 3/i],
  ["xcstrings", '{"strings": {}}', /^Line 1, column 1: .*sourceLanguage/],
  ["yaml", "a: b\nc: [d\n", /^Line [23], column \d+: /],
  ["yaml", "a: b\n---\nc: d\n", /^Line \d, column \d+: .*more than one YAML document/],
  ["yaml", "a: b }\n}\n", /^Line 2, column 1: /],
  ["yaml", "a: [b] c\n", /^Line 1, column 8: /],
  ["yaml-rails", "en:\n  a: 'b\n", /^Line \d, column \d+: /],
  ["properties", "a = b\nc = \\u12x4\n", /^Line 2, column 5: /],
  ["resx", '<root>\n  <data name="a">\n</root>', /^Line 3, column 1: /],
  ["xliff", "<xliff><file></xliff>", /^Line 1, column \d+: /],
  ["xliff-apple", "<other/>", /^Line 1, column 1: /],
  ["android-xml", '<resources>\n  <string name="a">b & c</string>', /^Line 2, column 22: /],
  ["android-xml", "<resources><string name=a/></resources>", /^Line 1, column 25: /],
  ["compose-xml", "<resources>&nope;</resources>", /^Line 1, column 12: /],
  ["compose-xml", "<resources>\u0001</resources>", /^Line 1, column 12: /],
  ["ios-strings", '"a" = "b";\n"c" = "d"', /^Line 2, column 10: /],
  ["ios-strings", '"a" = "b', /^Line 1, column 7: /],
  ["ios-strings", "/* open", /^Line 1, column 1: /],
  ["ios-stringsdict", "<plist><dict>\n<string/></dict></plist>", /^Line 2, column 1: /],
  ["po", 'msgid "a"\nmsgstr "b', /^Line 2, column 8: /],
  ["po", 'msgid "a"\nmsgstr "b"\nnonsense', /^Line 3, column 1: /],
  ["po", 'msgstr "b"', /^Line 1, column 1: /],
  ["csv", 'key,en\na,"b', /^Line 2, column 3: /],
  ["csv", 'key,en\na,"b"c', /^Line 2, column 6: /],
  ["csv", "a,b\n1,2\n", /^Line 1, column 1: .*name the columns/],
])("%s refuses %j and says where", (id, file, message) => {
  expect(readMessage(id, file)).toMatch(message);
});

test.each<[FormatId, string, RegExp]>([
  ["properties", "a = 1\na = 2\n", /^Line 2, column 1: .*more than once/],
  ["ios-strings", '"a" = "1";\n"a" = "2";', /^Line 2, column 1: .*more than once/],
  ["csv", "key,en\na,1\na,2\n", /^Line 3, column 1: .*more than once/],
  ["po", 'msgid "a"\nmsgstr "1"\n\nmsgid "a"\nmsgstr "2"\n', /more than once/],
  ["yaml", "a: 1\na: 2\n", /^Line 2, column 1: /],
  [
    "resx",
    '<root><data name="a"><value>1</value></data><data name="a"><value>2</value></data></root>',
    /more than once/,
  ],
  [
    "android-xml",
    '<resources><string name="a">1</string><string name="a">2</string></resources>',
    /more than once/,
  ],
  ["xcstrings", '{"sourceLanguage":"en","strings":{"a":{},"a":{}}}', /more than once/],
])("%s refuses a key that appears twice in %j", (id, file, message) => {
  expect(readMessage(id, file)).toMatch(message);
});

test("deeply nested XML is refused instead of ending in a stack overflow", () => {
  const depth = 100_000;
  const file = `<resources>${"<b>".repeat(depth)}${"</b>".repeat(depth)}</resources>`;
  expect(readMessage("android-xml", file)).toMatch(/^Line 1, column \d+: /);
});

test("YAML aliases cannot multiply into more text than a file may hold", () => {
  const levels = Array.from({ length: 30 }, (_, level) =>
    level === 0
      ? "l0: &l0 [x, x]"
      : `l${level}: &l${level} [*l${level - 1}, *l${level - 1}, *l${level - 1}]`,
  );
  expect(readMessage("yaml", `${levels.join("\n")}\n`)).not.toBe("the file was accepted");
});

test.each(["csv", "po", "properties", "ios-strings", "android-xml"] as const)(
  "%s refuses a file over 5 MB",
  (id) => {
    expect(readMessage(id, "a".repeat(MAX_FILE_BYTES + 1))).toMatch(/larger than 5 MB/);
  },
);

test("bytes that are no UTF-8 are refused, except where a format is Latin-1 by tradition", () => {
  const latin1 = Uint8Array.from([0x61, 0x3d, 0xe9, 0x0a]);
  expect(readMessage("csv", latin1)).toMatch(/UTF-8/);
  expect(fileAdapterFor("properties").read(latin1, options).entries).toEqual([
    { name: "a", text: "é" },
  ]);
});

test("a language that a file does not have is an error that names those it has", () => {
  const file = '{"sourceLanguage": "en", "strings": {"a": {}}}';
  expect(() => fileAdapterFor("xcstrings").read(file, { lang: "de" })).toThrow(
    'The file has no texts in "de". It has: en.',
  );
});

test.each(MOST_SPECIFIC_FIRST.map((adapter) => [adapter.id, adapter] as const))(
  "%s takes time in proportion to a text of one repeated character",
  (_id, adapter) => {
    for (const character of ["#", "%", "\n", "\\", "'", " ", "}"]) {
      const repeated = character.repeat(100_000);
      const quoted = character === "}" ? "" : repeated;
      const entries = [
        { name: "plain", text: `${repeated}a` },
        { name: "plural", text: `{count, plural, one {a} other {${quoted}a}}` },
        { name: `${repeated}a`, text: "a" },
      ];
      const { data } = adapter.create(entries, options);
      expect(() => adapter.read(data, options)).not.toThrow();
    }
  },
);

test.each(["json-nested", "i18next", "yaml", "yaml-rails"] as const)(
  "%s reports a name with more groups than the file could be read back with",
  (id) => {
    const { losses } = fileAdapterFor(id).create(
      [{ name: `${"a.".repeat(50_000)}b`, text: "c" }],
      options,
    );
    expect(losses.map((loss) => loss.reason)).toEqual(["nests more than 64 levels deep"]);
  },
);
