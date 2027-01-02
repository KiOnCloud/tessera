import * as fc from "fast-check";
import { expect, test } from "vitest";
import { decodeTmx, readTmx, TMX_TRANSLATIONS_PER_FILE, writeTmx } from "./tmx";

const file = (body: string, header = 'srclang="en"') =>
  `<?xml version="1.0"?>\n<!DOCTYPE tmx SYSTEM "tmx14.dtd">\n<tmx version="1.4"><header ${header}/><body>${body}</body></tmx>`;
const unit = (...variants: [string, string][]) =>
  `<tu>${variants.map(([lang, seg]) => `<tuv xml:lang="${lang}"><seg>${seg}</seg></tuv>`).join("")}</tu>`;

test("a file of another tool is read with its codes, entities and older attributes", () => {
  const read = readTmx(
    file(
      `<tu><note>menu</note><tuv lang="EN-us"><seg>Hello <ph>{name}</ph> &amp; <hi>all</hi></seg></tuv><tuv lang="vi"><seg>Ch&#224;o <ph>{name}</ph> &amp; <![CDATA[<b>]]></seg></tuv></tu>`,
    ),
  );
  expect(read).toEqual({
    units: [
      {
        source: "Hello {name} & all",
        sourceLang: "en",
        translations: [{ lang: "vi", text: "Chào {name} & <b>" }],
      },
    ],
    skipped: {},
  });
});

test("a unit is read from the language the project translates from, whatever the file calls its source", () => {
  const body = unit(["vi", "Xin chào"], ["en", "Hello"], ["ja", "こんにちは"]);
  expect(readTmx(file(body, 'srclang="vi"'), "en").units).toEqual([
    {
      source: "Hello",
      sourceLang: "en",
      translations: [
        { lang: "vi", text: "Xin chào" },
        { lang: "ja", text: "こんにちは" },
      ],
    },
  ]);
});

test("translations that cannot be used are counted by reason", () => {
  const { units, skipped } = readTmx(
    file(
      [
        unit(["de", "Hallo"], ["fr", "Salut"]),
        unit(["en", "Pay"], ["vi", " "], ["ja", "払う"], ["ja", "支払う"], ["?", "x"]),
        unit(["en", "Hi <ph/>"], ["vi", "Chào"]),
        unit(["en", "Hi"], ["vi", "Chào <ph/>"]),
      ].join(""),
    ),
    "en",
  );
  expect(units).toEqual([
    { source: "Pay", sourceLang: "en", translations: [{ lang: "ja", text: "払う" }] },
  ]);
  expect(skipped).toEqual({
    "no-source": 1,
    empty: 1,
    "repeated-language": 1,
    "no-language": 1,
    "lost-placeholder": 2,
  });
});

test.each([
  ["", "no <tmx> element"],
  ['{"a": 1}', "does not start with <tmx>"],
  ["<xliff/>", "does not start with <tmx>"],
  ["<tmx><body>", "ends before </body>"],
  ["<tmx>\n<body></tmx>", "(line 2)"],
  [file(unit(["en", "a & b"], ["vi", "x"])), "&amp;"],
  ['<!DOCTYPE tmx [<!ENTITY a "aaaa">]><tmx/>', "its own document type"],
  [file(unit(["en", "&xxe;"], ["vi", "x"])), "unknown entity"],
])("%j is refused with a reason", (content, reason) => {
  expect(() => readTmx(content)).toThrow(reason);
});

test("a file over the limit is refused before all of it is kept", () => {
  const units = Array.from({ length: TMX_TRANSLATIONS_PER_FILE + 1 }, (_unused, index) => ({
    source: `Text ${index}`,
    sourceLang: "en",
    translations: [{ lang: "vi", text: `Chữ ${index}` }],
  }));
  expect(() => readTmx(writeTmx(units, "en"))).toThrow("more than 10,000 translations");
  expect(readTmx(writeTmx(units.slice(1), "en")).units).toHaveLength(TMX_TRANSLATIONS_PER_FILE);
});

test("the encodings that translation tools write are decoded, and a wrong one is refused", () => {
  const text = '<?xml version="1.0" encoding="UTF-16"?><tmx>Chào</tmx>';
  const utf16 = new Uint8Array(new Uint16Array([...text].map((c) => c.charCodeAt(0))).buffer);
  expect(decodeTmx(utf16)).toBe(text);
  expect(decodeTmx(new TextEncoder().encode(text))).toBe(text);
  const latin = '<?xml version="1.0" encoding="windows-1252"?><tmx>\u00e9</tmx>';
  expect(decodeTmx(Uint8Array.from(latin, (c) => c.charCodeAt(0)))).toBe(latin);
  expect(() => decodeTmx(new Uint8Array([0x3c, 0x74, 0xff, 0x80]))).toThrow("Save it as UTF-8");
});

const phrase = fc
  .string({ unit: "grapheme", minLength: 1, maxLength: 40 })
  .filter((text) => text.trim() !== "" && !/[\p{Cc}\p{Cs}\ufffe\uffff]/u.test(text));

test("what is exported is read back unchanged", async () => {
  await fc.assert(
    fc.property(
      fc.array(fc.record({ source: phrase, vi: phrase, ja: phrase }), { maxLength: 8 }),
      (rows) => {
        const units = rows.map(({ source, vi, ja }) => ({
          source,
          sourceLang: "en",
          translations: [
            { lang: "vi", text: vi },
            { lang: "ja", text: ja },
          ],
        }));
        expect(readTmx(writeTmx(units, "en"), "en")).toEqual({ units, skipped: {} });
      },
    ),
  );
});
