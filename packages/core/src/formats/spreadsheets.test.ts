import * as fc from "fast-check";
import { Zip, ZipPassThrough, zipSync } from "fflate";
import { expect, test } from "vitest";
import { fileAdapterFor } from "./file-adapters";
import { SAMPLE_SHEET, sampleWorkbook, workbookOf } from "./sample-workbook";
import { FormatError } from "./types";
import { MAX_UNPACKED_BYTES, MAX_ZIP_ENTRIES, unpackZip } from "./zip";

const csv = fileAdapterFor("csv");
const xlsx = fileAdapterFor("xlsx");
const SHEET_PATH = "xl/worksheets/sheet1.xml";

const textOf = (bytes: Uint8Array | undefined) =>
  bytes === undefined ? "" : new TextDecoder().decode(bytes);
const sheetOf = (data: string | Uint8Array, path = SHEET_PATH) =>
  typeof data === "string" ? "" : textOf(unpackZip(data).get(path));

const FORMULA_STARTS = ["=", "+", "-", "@", "\t", "\r"];

test.each(FORMULA_STARTS)("CSV keeps a text that starts with %j from running", (start) => {
  const entries = [
    { name: `${start}key`, text: `${start}HYPERLINK("http://example.com")`, context: `${start}1` },
    { name: "quoted", text: `'${start}1` },
  ];
  const { data, losses } = csv.create(entries, { lang: "en" });
  expect(losses).toEqual([]);
  const cells = String(data)
    .split("\n")
    .slice(1)
    .flatMap((row) => row.split(","));
  for (const cell of cells) expect(cell).not.toMatch(/^"?[=+\-@\t\r]/);
  expect(csv.read(data, { lang: "en" }).entries.map(({ name, text }) => ({ name, text }))).toEqual(
    entries.map(({ name, text }) => ({ name, text })),
  );
});

test("CSV never writes a cell that a spreadsheet would run, whatever the text", async () => {
  const risky = fc.string({ unit: fc.constantFrom(..."=+-@\t\r'a"), maxLength: 8 });
  await fc.assert(
    fc.property(risky, risky, (name, text) => {
      const { data, losses } = csv.create([{ name, text }], { lang: "en" });
      if (losses.length > 0) return;
      const row = String(data).slice("key,context,en\n".length);
      expect(row).not.toMatch(/(?:^|,)"?[=+\-@\t\r]/);
      expect(csv.read(data, { lang: "en" }).entries).toEqual([{ name, text }]);
    }),
  );
});

test("CSV adds a column for a new language and a row for a new key", () => {
  const file = "key,en\na,Yes\n\nb,No";
  const merged = csv.merge(
    file,
    [
      { name: "b", text: "Không" },
      { name: "c", text: "Có, rồi" },
    ],
    { lang: "vi" },
  );
  expect(merged).toEqual({
    data: 'key,en,vi\na,Yes,\n\nb,No,Không\nc,,"Có, rồi"\n',
    losses: [],
  });
});

test("CSV removes a row for the source language and empties a cell for another", () => {
  const file = "key,en,vi\na,Yes,Có\nb,No,Không\n";
  const options = { sourceLang: "en", remove: ["a"] };
  expect(csv.merge(file, [], { ...options, lang: "en" }).data).toBe("key,en,vi\nb,No,Không\n");
  expect(csv.merge(file, [], { ...options, lang: "vi" }).data).toBe(
    "key,en,vi\na,Yes,\nb,No,Không\n",
  );
});

test("CSV with one text column has no language of its own", () => {
  const file = "key;text\na;Yes\n";
  expect(csv.languages(file)).toEqual([]);
  expect(csv.read(file, { lang: "vi" }).entries).toEqual([{ name: "a", text: "Yes" }]);
  expect(csv.merge(file, [{ name: "a", text: "Có; rồi" }], { lang: "vi" }).data).toBe(
    'key;text\na;"Có; rồi"\n',
  );
});

test("a context without a column for it is reported", () => {
  const merged = csv.merge("key,en\n", [{ name: "a", text: "b", context: "c" }], { lang: "en" });
  expect(merged.data).toBe("key,en\na,b\n");
  expect(merged.losses).toEqual([
    {
      name: "a",
      effect: "altered",
      reason: "loses its context, as the table has no column for it",
    },
  ]);
});

test("a workbook is read with shared, styled and calculated cells", () => {
  const read = xlsx.read(sampleWorkbook(), { lang: "en" });
  expect(read.entries).toEqual([
    { name: "checkout.title", text: "Checkout", context: "Shown in the tab" },
    { name: "count.max", text: "42" },
    { name: "total", text: "Checkout!" },
  ]);
  expect(xlsx.read(sampleWorkbook(), { lang: "vi" })).toEqual({
    languages: ["en", "vi"],
    entries: [{ name: "checkout.title", text: "Thanh toán", context: "Shown in the tab" }],
    losses: [{ name: "total", effect: "left-out", reason: "has the error #NAME? in its cell" }],
  });
});

test("a workbook keeps every part and cell that a merge does not change", () => {
  const before = sampleWorkbook();
  const merged = xlsx.merge(
    before,
    [
      { name: "checkout.title", text: "Giỏ hàng" },
      { name: "count.max", text: "43" },
      { name: "total", text: "Tổng" },
      { name: "new", text: "=1+1" },
    ],
    { lang: "vi" },
  );
  expect(merged.losses).toEqual([
    {
      name: "total",
      effect: "left-out",
      reason: "is the result of a formula in the workbook",
    },
  ]);
  const after = unpackZip(merged.data as Uint8Array);
  for (const [path, bytes] of unpackZip(before)) {
    if (path !== "xl/worksheets/sheet2.xml") expect(after.get(path)).toEqual(bytes);
  }
  const cell = (reference: string, text: string, style = "") =>
    `<c r="${reference}"${style} t="inlineStr"><is><t xml:space="preserve">${text}</t></is></c>`;
  expect(textOf(after.get("xl/worksheets/sheet2.xml"))).toBe(
    SAMPLE_SHEET.replace(
      '<c r="D2" s="4" t="inlineStr"><is><t>Thanh toán</t></is></c>',
      cell("D2", "Giỏ hàng", ' s="4"'),
    )
      .replace("<v>42</v></c></row>", `<v>42</v></c>${cell("D3", "43")}</row>`)
      .replace(
        "</row></sheetData>",
        `</row><row r="5">${cell("A5", "new")}${cell("D5", "=1+1")}</row></sheetData>`,
      ),
  );
});

test.each(FORMULA_STARTS)("a workbook stores a text that starts with %j as text", (start) => {
  const entries = [{ name: `${start}key`, text: `${start}1+1` }];
  const { data, losses } = xlsx.create(entries, { lang: "en" });
  expect(losses).toEqual([]);
  expect(sheetOf(data)).not.toMatch(/<f[ >]/);
  expect(sheetOf(data)).toContain('t="inlineStr"');
  expect(xlsx.read(data, { lang: "en" }).entries).toEqual(entries);
});

test("the same texts make the same workbook, byte for byte", () => {
  const entries = [{ name: "a", text: "b" }];
  expect(xlsx.create(entries, { lang: "en" })).toEqual(xlsx.create(entries, { lang: "en" }));
});

test("a text that a cell of Excel cannot hold is reported", () => {
  const text = "a".repeat(32_768);
  const { losses } = xlsx.create([{ name: "long", text }], { lang: "en" });
  expect(losses.map((loss) => loss.effect)).toEqual(["left-out"]);
  expect(losses[0]?.reason).toContain("32,767");
});

test("a workbook with a repeated key names the cell", () => {
  const sheet = SAMPLE_SHEET.replace("count.max", "checkout.title");
  const workbook = workbookOf({ "xl/worksheets/sheet2.xml": sheet });
  expect(() => xlsx.read(workbook, { lang: "en" })).toThrow(/^Cell A3 of xl.*more than once/);
});

test("a workbook part with a document type is refused", () => {
  const sheet = `<!DOCTYPE a [<!ENTITY b "c">]>${SAMPLE_SHEET.replace(/^<\?xml.*\?>\n/, "")}`;
  const workbook = workbookOf({ "xl/worksheets/sheet2.xml": sheet });
  expect(() => xlsx.read(workbook, { lang: "en" })).toThrow(/DOCTYPE/);
});

const refuses = (bytes: Uint8Array, message: RegExp) => {
  expect(() => xlsx.read(bytes, { lang: "en" })).toThrow(FormatError);
  expect(() => xlsx.read(bytes, { lang: "en" })).toThrow(message);
  expect(xlsx.detect(bytes, "texts.xlsx")).toBe(false);
};

const sizeFieldOf = (bytes: Uint8Array) => {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const directory = view.getUint32(bytes.length - 6, true);
  return { view, at: directory + 24 };
};

test("a zip bomb is refused by the size that it declares", () => {
  const bomb = zipSync({ "xl/workbook.xml": new Uint8Array(MAX_UNPACKED_BYTES + 1) }, { level: 9 });
  expect(bomb.length).toBeLessThan(100_000);
  refuses(bomb, /unpacks to more than 20 MB/);
});

test("a zip bomb that lies about its size is stopped at the size that it declares", () => {
  const bomb = zipSync({ "xl/workbook.xml": new Uint8Array(MAX_UNPACKED_BYTES * 3) }, { level: 9 });
  const { view, at } = sizeFieldOf(bomb);
  view.setUint32(at, 1000, true);
  refuses(bomb, /damaged/);
});

test("many small entries cannot add up past the limit", () => {
  const third = new Uint8Array(Math.ceil(MAX_UNPACKED_BYTES / 3) + 1);
  refuses(zipSync({ a: third, b: third, c: third }), /unpacks to more than 20 MB/);
});

test("an archive with too many entries is refused", () => {
  const names = Array.from({ length: MAX_ZIP_ENTRIES + 1 }, (_, index) => [
    `entry-${index}`,
    new Uint8Array(0),
  ]);
  refuses(zipSync(Object.fromEntries(names)), /more than 1000 files/);
});

test("an archive that is damaged, cut off or repeats a name is refused", () => {
  const workbook = sampleWorkbook();
  refuses(workbook.slice(0, -30), /damaged/);
  refuses(Uint8Array.from([0x50, 0x4b, 3, 4]), /damaged/);
  const flipped = workbook.slice();
  const { view, at } = sizeFieldOf(flipped);
  view.setUint32(at - 8, 0, true);
  refuses(flipped, /damaged/);

  const pieces: Uint8Array[] = [];
  const twice = new Zip((_error, piece) => pieces.push(piece));
  for (let copy = 0; copy < 2; copy++) {
    const file = new ZipPassThrough("same");
    twice.add(file);
    file.push(new Uint8Array(1), true);
  }
  twice.end();
  refuses(Uint8Array.from(pieces.flatMap((piece) => [...piece])), /damaged/);
});

test("an old or protected workbook says what to do", () => {
  refuses(Uint8Array.from([0xd0, 0xcf, 0x11, 0xe0]), /Save it as \.xlsx without a password/);
});
