import { expect, test } from "vitest";
import { fileAdapterFor } from "./file-adapters";
import type { FormatId } from "./types";

const read = (id: FormatId, file: string | Uint8Array, lang = "en") =>
  fileAdapterFor(id).read(file, { lang, sourceLang: "en" });

const resources = (body: string) => `<resources>${body}</resources>`;
const androidText = (content: string) =>
  read("android-xml", resources(`<string name="a">${content}</string>`)).entries[0]?.text;
const composeText = (content: string) =>
  read("compose-xml", resources(`<string name="a">${content}</string>`)).entries[0]?.text;
const written = (id: FormatId, text: string) =>
  String(fileAdapterFor(id).create([{ name: "a", text }], { lang: "en" }).data);

test.each([
  ["  two\n   lines  ", "two lines"],
  ['"  kept  "', "  kept  "],
  ['Don\\\'t \\"quote\\"', 'Don\'t "quote"'],
  ["\\u0041\\n\\t\\@\\?", "A\n\t@?"],
  ["a &lt; b &amp;&amp; c", "a < b && c"],
  ["<b>Bold</b> and <i>more</i>", "<b>Bold</b> and <i>more</i>"],
  ['Hello <xliff:g id="name" example="Ana">%1$s</xliff:g>!', "Hello %1$s!"],
  ["&lt;b&gt;not bold&lt;/b&gt;", "&lt;b>not bold&lt;/b>"],
])("Android reads %j as %j", (content, text) => {
  expect(androidText(content)).toBe(text);
});

test.each([
  ["@string/a", "\\@string/a"],
  ["?attr", "\\?attr"],
  [" spaced ", "\\u0020spaced\\u0020"],
  ["a  b", "a\\u0020 b"],
  ['It\'s "ok"', 'It\\\'s \\"ok\\"'],
  ["a < b & c", "a &lt; b &amp; c"],
  ["<b>x</b>", "<b>x</b>"],
  ["line\nbreak", "line\\nbreak"],
])("Android writes %j as %j", (text, content) => {
  expect(written("android-xml", text)).toContain(`<string name="a">${content}</string>`);
});

test("Android marks a text whose placeholders have no position", () => {
  expect(written("android-xml", "%s of %s")).toContain('<string name="a" formatted="false">');
  expect(written("android-xml", "%1$s of %2$s, 50%%")).toContain('<string name="a">');
});

test("Android skips what is not for translation and reports what differs by product", () => {
  const file = resources(
    '<string name="a" translatable="false">x</string><string name="b">@string/c</string>' +
      '<string name="c" product="tablet">x</string><plurals name="d"><item quantity="lots">x</item></plurals>' +
      '<integer name="e">1</integer>',
  );
  const { entries, losses } = read("android-xml", file);
  expect(entries).toEqual([]);
  expect(losses.map(({ name, reason }) => [name, reason])).toEqual([
    ["c", "differs by product"],
    ["d", 'has the quantity "lots", which Android does not know'],
  ]);
  const merged = fileAdapterFor("android-xml").merge(
    file,
    ["a", "b", "c", "d"].map((name) => ({ name, text: "y" })),
    { lang: "en" },
  );
  expect(merged.data).toBe(file);
  expect(merged.losses.map((loss) => loss.effect)).toEqual(Array(4).fill("left-out"));
});

test("Android refuses names that cannot be resources", () => {
  const { losses } = fileAdapterFor("android-xml").create(
    [
      { name: "checkout title", text: "a" },
      { name: "1st", text: "b" },
      { name: "class", text: "c" },
    ],
    { lang: "en" },
  );
  expect(losses.map((loss) => loss.name)).toEqual(["checkout title", "1st"]);
});

test("a list of Android is written only when every item has a text", () => {
  const source = ["a", "b"].map((text, index) => ({ name: `steps[${index}]`, text }));
  const adapter = fileAdapterFor("android-xml");
  const options = { lang: "vi", source };
  const whole = adapter.create(source, options);
  expect(whole.losses).toEqual([]);
  expect(String(whole.data)).toContain("<item>a</item>\n        <item>b</item>");
  const half = adapter.create(source.slice(0, 1), options);
  expect(half.losses.map(({ name, effect }) => [name, effect])).toEqual([["steps[0]", "left-out"]]);
});

test("Compose reads quotes and apostrophes as they stand", () => {
  expect(composeText('Don\'t "quote"')).toBe('Don\'t "quote"');
  expect(composeText("a\\nb\\u0041\\'")).toBe("a\nbA\\'");
  expect(written("compose-xml", "Don't")).toContain("Don't");
});

const utf16 = (text: string) => {
  const bytes = new Uint8Array(2 + text.length * 2);
  bytes.set([0xff, 0xfe]);
  const view = new DataView(bytes.buffer);
  for (let at = 0; at < text.length; at++) view.setUint16(2 + at * 2, text.charCodeAt(at), true);
  return bytes;
};

test("a .strings file in UTF-16 stays in UTF-16", () => {
  const file = '/* Title */\r\n"a" = "Thanh toán";\r\n';
  expect(read("ios-strings", utf16(file)).entries).toEqual([
    { name: "a", text: "Thanh toán", context: "Title" },
  ]);
  const merged = fileAdapterFor("ios-strings").merge(
    utf16(file),
    [
      { name: "a", text: "Giỏ" },
      { name: "b", text: "Mới", context: "New */ one" },
    ],
    { lang: "vi" },
  );
  expect(merged.data).toEqual(
    utf16('/* Title */\r\n"a" = "Giỏ";\r\n/* New * / one */\r\n"b" = "Mới";\r\n'),
  );
});

test("a .strings file takes the older spellings of Apple", () => {
  const file = "{ }";
  expect(() => read("ios-strings", file)).toThrow(/^Line 1, column 1/);
  expect(read("ios-strings", 'key = value;\n\'b\' = "\\U00e9\\101";\n"c";').entries).toEqual([
    { name: "key", text: "value" },
    { name: "b", text: "éA" },
    { name: "c", text: "c" },
  ]);
});

const plist = (format: string, variables: Record<string, Record<string, string>>) => {
  const dictionaries = Object.entries(variables).map(
    ([name, forms]) =>
      `<key>${name}</key><dict><key>NSStringFormatSpecTypeKey</key><string>NSStringPluralRuleType</string>` +
      `<key>NSStringFormatValueTypeKey</key><string>d</string>${Object.entries(forms)
        .map(([form, text]) => `<key>${form}</key><string>${text}</string>`)
        .join("")}</dict>`,
  );
  return `<plist version="1.0"><dict><key>a</key><dict><key>NSStringLocalizedFormatKey</key><string>${format}</string>${dictionaries.join("")}</dict></dict></plist>`;
};

test("a .stringsdict with two numbers becomes a message with two plurals and back", () => {
  const file = plist("%1$#@files@ in %2$#@folders@", {
    files: { one: "%d file", other: "%d files" },
    folders: { one: "%d folder", other: "%d folders" },
  });
  const { entries } = read("ios-stringsdict", file);
  const text =
    "{files, plural, one {# file} other {# files}} in {folders, plural, one {# folder} other {# folders}}";
  expect(entries).toEqual([{ name: "a", text }]);
  const changed = text.replace(" in ", " inside ");
  const merged = fileAdapterFor("ios-stringsdict").merge(file, [{ name: "a", text: changed }], {
    lang: "en",
  });
  expect(merged).toEqual({ data: file.replace("@ in %2", "@ inside %2"), losses: [] });
});

test("a .stringsdict that calls itself or grows without end is reported, not followed", () => {
  const loop = read("ios-stringsdict", plist("%#@a@", { a: { other: "%#@a@" } }));
  expect(loop.entries).toEqual([]);
  expect(loop.losses).toHaveLength(1);
  const many = Array(200).fill("%#@b@").join("");
  const wide = read(
    "ios-stringsdict",
    plist(Array(200).fill("%#@a@").join(""), { a: { other: many }, b: { other: "x".repeat(99) } }),
  );
  expect(wide.losses.map((loss) => loss.reason)).toEqual(["has plurals that expand too far"]);
});

test("a .stringsdict takes only plurals", () => {
  const { losses } = fileAdapterFor("ios-stringsdict").create([{ name: "a", text: "b" }], {
    lang: "en",
  });
  expect(losses).toEqual([
    {
      name: "a",
      effect: "left-out",
      reason: "is not a plural, and belongs in a .strings file",
    },
  ]);
});

const catalog = (strings: Record<string, unknown>) =>
  JSON.stringify({ sourceLanguage: "en", strings, version: "1.0" }, null, 2);

test("a String Catalog leaves out what nobody has translated and what differs by device", () => {
  const unit = (state: string, value: string) => ({ stringUnit: { state, value } });
  const file = catalog({
    device: {
      localizations: { vi: { variations: { device: { mac: unit("translated", "x") } } } },
    },
    fresh: { localizations: { vi: unit("new", "fresh") } },
    fixed: { shouldTranslate: false, localizations: { vi: unit("translated", "x") } },
    none: {},
  });
  const { entries, losses } = read("xcstrings", file, "vi");
  expect(entries).toEqual([]);
  expect(losses).toEqual([
    { name: "device", effect: "left-out", reason: "differs by device, not by a number" },
  ]);
});

test("a String Catalog gains a language, and a new key names its source text", () => {
  const file =
    '{\n  "sourceLanguage" : "en",\n  "strings" : {\n    "a" : {\n\n    }\n  },\n  "version" : "1.0"\n}';
  const merged = fileAdapterFor("xcstrings").merge(
    file,
    [
      { name: "a", text: "Một" },
      { name: "key", text: "Hai" },
    ],
    { lang: "vi", sourceLang: "en", source: [{ name: "key", text: "Two" }] },
  );
  expect(merged.losses).toEqual([]);
  expect(fileAdapterFor("xcstrings").languages(merged.data)).toEqual(["en", "vi"]);
  expect(read("xcstrings", merged.data as string).entries).toEqual([
    { name: "a", text: "a" },
    { name: "key", text: "Two" },
  ]);
  expect(read("xcstrings", merged.data as string, "vi").entries).toEqual([
    { name: "a", text: "Một" },
    { name: "key", text: "Hai" },
  ]);
  expect(JSON.parse(String(merged.data)).strings.key.extractionState).toBe("manual");
});

test("an export of Xcode takes translations for its own units only", () => {
  const unit = '<trans-unit id="a"><source>A</source></trans-unit>';
  const file = `<xliff version="1.2"><file original="App/Localizable.strings" source-language="en" target-language="vi"><body>${unit}</body></file></xliff>`;
  const merged = fileAdapterFor("xliff-apple").merge(
    file,
    [
      { name: "a", text: "Một" },
      { name: "b", text: "Hai" },
    ],
    { lang: "vi", sourceLang: "en" },
  );
  expect(read("xliff-apple", merged.data as string, "vi").entries).toEqual([
    { name: "a", text: "Một" },
  ]);
  expect(merged.losses).toEqual([
    {
      name: "b",
      effect: "left-out",
      reason: "is not in the file, and Xcode takes back only what it exported",
    },
  ]);
});
