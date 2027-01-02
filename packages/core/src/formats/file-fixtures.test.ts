import { expect, test } from "vitest";
import android from "../../fixtures/android-xml/values-pl/strings.xml?raw";
import arb from "../../fixtures/arb/app_en.arb?raw";
import compose from "../../fixtures/compose-xml/composeResources/values-vi/strings.xml?raw";
import csv from "../../fixtures/csv/translations.csv?raw";
import i18next from "../../fixtures/i18next/pl.json?raw";
import iosStrings from "../../fixtures/ios-strings/vi.lproj/Localizable.strings?raw";
import stringsdict from "../../fixtures/ios-stringsdict/ar.lproj/Localizable.stringsdict?raw";
import jsonFlat from "../../fixtures/json-flat/tabs-crlf.json?raw";
import jsonNested from "../../fixtures/json-nested/en.json?raw";
import poTemplate from "../../fixtures/po/messages.pot?raw";
import po from "../../fixtures/po/pl.po?raw";
import properties from "../../fixtures/properties/messages_vi.properties?raw";
import resx from "../../fixtures/resx/Resources.vi.resx?raw";
import xcstrings from "../../fixtures/xcstrings/Localizable.xcstrings?raw";
import xliff from "../../fixtures/xliff/messages.vi.xlf?raw";
import xliffApple from "../../fixtures/xliff-apple/vi.xliff?raw";
import yaml from "../../fixtures/yaml/vi.yaml?raw";
import yamlFlat from "../../fixtures/yaml-flat/en.yaml?raw";
import yamlRails from "../../fixtures/yaml-rails/pl.yml?raw";
import { detectFileFormat } from "./detect";
import { fileAdapterFor } from "./file-adapters";
import { sampleWorkbook } from "./sample-workbook";
import type { FormatId } from "./types";

type Change = { name: string; text: string; before: string[]; after: string[] };
type Sample = { id: FormatId; filename: string; lang: string; file: string; change: Change };

const samples: Sample[] = [
  {
    id: "json-flat",
    filename: "tabs-crlf.json",
    lang: "en",
    file: jsonFlat,
    change: {
      name: "checkout.pay",
      text: 'Pay "now"',
      before: ['\t"checkout.pay": "Pay {{amount}}",'],
      after: ['\t"checkout.pay": "Pay \\"now\\"",'],
    },
  },
  {
    id: "json-nested",
    filename: "en.json",
    lang: "en",
    file: jsonNested.replaceAll("{{", "{").replaceAll("}}", "}"),
    change: {
      name: "checkout.errors.404",
      text: "No such order.",
      before: ['      "404": "This order no longer exists."'],
      after: ['      "404": "No such order."'],
    },
  },
  {
    id: "arb",
    filename: "app_en.arb",
    lang: "en",
    file: arb,
    change: {
      name: "signOut",
      text: "Log out",
      before: ['  "signOut": "Sign out"'],
      after: ['  "signOut": "Log out"'],
    },
  },
  {
    id: "i18next",
    filename: "pl.json",
    lang: "pl",
    file: i18next,
    change: {
      name: "checkout.items",
      text: "{count, plural, one {# rzecz} few {# produkty w koszyku} many {# produktów w koszyku} other {# produktu w koszyku}}",
      before: ['        "items_one": "{{count}} produkt w koszyku",'],
      after: ['        "items_one": "{{count}} rzecz",'],
    },
  },
  {
    id: "yaml",
    filename: "vi.yaml",
    lang: "vi",
    file: yaml,
    change: {
      name: "checkout.title",
      text: "Thanh toán: bước cuối",
      before: ["  title: Thanh toán   # shown in the tab"],
      after: ['  title: "Thanh toán: bước cuối"   # shown in the tab'],
    },
  },
  {
    id: "yaml-flat",
    filename: "en.yaml",
    lang: "en",
    file: yamlFlat,
    change: {
      name: "account.delete",
      text: "Close account",
      before: ["account.delete: Delete account # asks again before it does"],
      after: ["account.delete: Close account # asks again before it does"],
    },
  },
  {
    id: "yaml-rails",
    filename: "pl.yml",
    lang: "pl",
    file: yamlRails,
    change: {
      name: "orders.hello",
      text: "Cześć, %{name}!",
      before: ['    hello: "Witaj, %{name}!"'],
      after: ['    hello: "Cześć, %{name}!"'],
    },
  },
  {
    id: "properties",
    filename: "messages_vi.properties",
    lang: "vi",
    file: properties,
    change: {
      name: "checkout.title",
      text: "Giỏ hàng",
      before: ["checkout.title = Thanh to\\u00E1n"],
      after: ["checkout.title = Gi\\u1ECF h\\u00E0ng"],
    },
  },
  {
    id: "resx",
    filename: "Resources.vi.resx",
    lang: "vi",
    file: resx,
    change: {
      name: "Checkout_Pay",
      text: "Trả {0} <ngay>",
      before: ["    <value>Trả {0} &amp; đóng</value>"],
      after: ["    <value>Trả {0} &lt;ngay&gt;</value>"],
    },
  },
  {
    id: "csv",
    filename: "translations.csv",
    lang: "vi",
    file: csv,
    change: {
      name: "checkout.discount",
      text: "=10+20%",
      before: ["checkout.discount;Starts with a minus;'-20% today;'-20% hôm nay"],
      after: ["checkout.discount;Starts with a minus;'-20% today;'=10+20%"],
    },
  },
  {
    id: "po",
    filename: "pl.po",
    lang: "pl",
    file: po,
    change: {
      name: "%d file",
      text: "{count, plural, one {# plik} few {# pliki} many {# dokumentów} other {# dokumentów}}",
      before: ['msgstr[2] "%d plików"'],
      after: ['msgstr[2] "%d dokumentów"'],
    },
  },
  {
    id: "xliff",
    filename: "messages.vi.xlf",
    lang: "vi",
    file: xliff,
    change: {
      name: "checkout.title",
      text: "Giỏ hàng",
      before: ['        <target state="translated">Thanh toán</target>'],
      after: ['        <target state="translated">Giỏ hàng</target>'],
    },
  },
  {
    id: "xliff-apple",
    filename: "vi.xliff",
    lang: "vi",
    file: xliffApple,
    change: {
      name: "Help",
      text: "Trợ giúp",
      before: [],
      after: ['        <target state="translated">Trợ giúp</target>'],
    },
  },
  {
    id: "android-xml",
    filename: "values-pl/strings.xml",
    lang: "pl",
    file: android,
    change: {
      name: "checkout_title",
      text: "Don't <b>panic</b>",
      before: ['    <string name="checkout_title">Kasa</string>'],
      after: ['    <string name="checkout_title">Don\\\'t <b>panic</b></string>'],
    },
  },
  {
    id: "compose-xml",
    filename: "composeResources/values-vi/strings.xml",
    lang: "vi",
    file: compose,
    change: {
      name: "items",
      text: "{count, plural, other {# món}}",
      before: ['        <item quantity="other">%1$d sản phẩm</item>'],
      after: ['        <item quantity="other">%1$d món</item>'],
    },
  },
  {
    id: "ios-strings",
    filename: "vi.lproj/Localizable.strings",
    lang: "vi",
    file: iosStrings,
    change: {
      name: "Cancel",
      text: 'Hủy "bỏ"',
      before: ['"Cancel" = "Hủy";'],
      after: ['"Cancel" = "Hủy \\"bỏ\\"";'],
    },
  },
  {
    id: "ios-stringsdict",
    filename: "ar.lproj/Localizable.stringsdict",
    lang: "ar",
    file: stringsdict,
    change: {
      name: "files",
      text: "{files, plural, zero {لا ملفات} one {ملف} two {ملفان} few {# ملفات} many {# ملفًا} other {# ملف}}",
      before: ["\t\t\t<string>ملف واحد</string>"],
      after: ["\t\t\t<string>ملف</string>"],
    },
  },
  {
    id: "xcstrings",
    filename: "Localizable.xcstrings",
    lang: "vi",
    file: xcstrings,
    change: {
      name: "files",
      text: "{count, plural, other {# tài liệu}}",
      before: ['                  "value" : "%lld tệp"'],
      after: ['                  "value" : "%lld tài liệu"'],
    },
  },
];

const cases = samples.map((sample) => [sample.id, sample] as const);

function differingLines(before: string, after: string) {
  const oldLines = before.split(/\r?\n/);
  const newLines = after.split(/\r?\n/);
  let start = 0;
  while (start < oldLines.length && oldLines[start] === newLines[start]) start++;
  let end = 0;
  while (
    end < oldLines.length - start &&
    end < newLines.length - start &&
    oldLines.at(-1 - end) === newLines.at(-1 - end)
  ) {
    end++;
  }
  return {
    before: oldLines.slice(start, oldLines.length - end),
    after: newLines.slice(start, newLines.length - end),
  };
}

test.each(cases)("%s is recognised in the sample file", (id, { file, filename }) => {
  expect(detectFileFormat(file, filename)).toBe(id);
  expect(detectFileFormat(new TextEncoder().encode(file), filename)).toBe(id);
});

test.each(cases)("%s is written back byte for byte", (id, { file, lang }) => {
  const adapter = fileAdapterFor(id);
  const options = { lang, sourceLang: "en" };
  const bytes = new TextEncoder().encode(file);
  const { entries } = adapter.read(file, options);
  expect(entries.length).toBeGreaterThan(0);
  expect(adapter.merge(file, entries, options)).toEqual({ data: file, losses: [] });
  expect(adapter.merge(bytes, entries, options).data).toBe(bytes);
});

test.each(cases)(
  "%s changes one text and leaves every other line",
  (id, { file, lang, change }) => {
    const options = { lang, sourceLang: "en" };
    const { name, text, before, after } = change;
    const merged = fileAdapterFor(id).merge(file, [{ name, text }], options);
    expect(merged.losses).toEqual([]);
    expect(differingLines(file, String(merged.data))).toEqual({ before, after });
    expect(String(merged.data).includes("\r\n")).toBe(file.includes("\r\n"));
    expect(String(merged.data).startsWith("\uFEFF")).toBe(file.startsWith("\uFEFF"));
  },
);

test("a gettext template shows the texts of the source language and none of another", () => {
  const adapter = fileAdapterFor("po");
  expect(detectFileFormat(poTemplate, "messages.pot")).toBe("po");
  expect(adapter.read(poTemplate, { lang: "en", sourceLang: "en" }).entries).toEqual([
    { name: "Checkout", text: "Checkout" },
    { name: "%d file", text: "{count, plural, one {# file} other {# files}}" },
  ]);
  expect(adapter.read(poTemplate, { lang: "vi", sourceLang: "en" }).entries).toEqual([]);
});

test("a workbook is recognised, read per language and returned unchanged", () => {
  const adapter = fileAdapterFor("xlsx");
  const workbook = sampleWorkbook();
  expect(detectFileFormat(workbook, "texts.xlsx")).toBe("xlsx");
  expect(adapter.languages(workbook)).toEqual(["en", "vi"]);
  for (const lang of ["en", "vi"]) {
    const { entries } = adapter.read(workbook, { lang });
    expect(entries.length).toBeGreaterThan(0);
    expect(adapter.merge(workbook, entries, { lang }).data).toBe(workbook);
  }
});
