import { expect, test } from "vitest";
import { detectFormat, fileNameFor } from "./detect";

test.each([
  ['{"a": "x", "b.c": "y"}', "en.json", "json-flat"],
  ['{"a": {"b": "x"}}', "en.json", "json-nested"],
  ['{"a": "x"}', "app_en.arb", "arb"],
  ['{"@@locale": "en", "a": "x"}', "en.json", "arb"],
  ['{"a": "x", "@a": {"description": "d"}}', "strings.json", "arb"],
  ["{}", "en.json", "json-flat"],
] as const)("%s named %s is %s", (text, filename, format) => {
  expect(detectFormat(text, filename)).toBe(format);
});

test.each([
  ['{"a": 1}', "en.json"],
  ['["a"]', "en.json"],
  ["not json", "en.json"],
  ["not json", "app_en.arb"],
])("%s named %s is not recognised", (text, filename) => {
  expect(detectFormat(text, filename)).toBeNull();
});

test("an exported file is named the way its ecosystem expects", () => {
  expect(fileNameFor("json-flat", "pt-BR")).toBe("pt-BR.json");
  expect(fileNameFor("json-nested", "vi")).toBe("vi.json");
  expect(fileNameFor("arb", "pt-BR")).toBe("app_pt_BR.arb");
});
