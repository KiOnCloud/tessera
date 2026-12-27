import { expect, test } from "vitest";
import arbEn from "../../fixtures/arb/app_en.arb?raw";
import arbVi from "../../fixtures/arb/app_vi.arb?raw";
import flatEn from "../../fixtures/json-flat/en.json?raw";
import flatMinified from "../../fixtures/json-flat/minified.json?raw";
import flatTabs from "../../fixtures/json-flat/tabs-crlf.json?raw";
import flatVi from "../../fixtures/json-flat/vi.json?raw";
import nestedEn from "../../fixtures/json-nested/en.json?raw";
import nestedJa from "../../fixtures/json-nested/ja.json?raw";
import { adapterFor, detectFormat, keepsItsBytes } from "./detect";
import type { FileFormatId } from "./types";

const fixtures: [filename: string, format: FileFormatId, text: string][] = [
  ["json-flat/en.json", "json-flat", flatEn],
  ["json-flat/vi.json", "json-flat", flatVi],
  ["json-flat/tabs-crlf.json", "json-flat", flatTabs],
  ["json-flat/minified.json", "json-flat", flatMinified],
  ["json-nested/en.json", "json-nested", nestedEn],
  ["json-nested/ja.json", "json-nested", nestedJa],
  ["arb/app_en.arb", "arb", arbEn],
  ["arb/app_vi.arb", "arb", arbVi],
];

test.each(fixtures)("%s is written back byte for byte", (_filename, format, text) => {
  const adapter = adapterFor(format);
  const parsed = adapter.parse(text);
  expect(adapter.serialize(parsed.entries, parsed.layout)).toBe(text);
  expect(keepsItsBytes(adapter, text, parsed)).toBe(true);
  expect(parsed.entries.length).toBeGreaterThan(0);
});

test.each(fixtures)("%s is recognised as its format", (filename, format, text) => {
  expect(detectFormat(text, filename)).toBe(format);
});

test("the sample with tabs really has Windows line endings and no final newline", () => {
  expect(flatTabs).toContain('{\r\n\t"checkout.pay"');
  expect(flatTabs.endsWith("}")).toBe(true);
});
