import { expect, test } from "vitest";
import { fields, InputError, oneOf, text, textList, wholeText } from "./input";

test("a body that is not an object is refused", () => {
  for (const body of [null, "x", 3, ["a"]]) {
    expect(() => fields(body)).toThrow(InputError);
  }
  expect(fields({ name: "Acme" })).toEqual({ name: "Acme" });
});

test("text must be a non-blank string within its length", () => {
  expect(text("Acme", "field.name")).toBe("Acme");
  expect(() => text("  ", "field.name")).toThrow("Name is required.");
  expect(() => text(7, "field.name")).toThrow("Name is required.");
  expect(() => text("abcdef", "field.name", 5)).toThrow("Name must be at most 5 characters.");
});

test("a list holds only text and has a size limit", () => {
  expect(textList(["vi", "ja"], "field.languages")).toEqual(["vi", "ja"]);
  expect(() => textList("vi", "field.languages")).toThrow("Languages must be a list");
  expect(() => textList(["vi", 3], "field.languages")).toThrow("Languages is required.");
  expect(() => textList(["a", "b", "c"], "field.languages", 2)).toThrow("at most 2 items");
});

test("a choice outside the options is refused with the options named", () => {
  expect(oneOf("owner", ["owner", "translator"], "field.role")).toBe("owner");
  expect(() => oneOf("admin", ["owner", "translator"], "field.role")).toThrow(
    "Role must be one of: owner, translator.",
  );
});

test("a whole file keeps its spaces and line endings, and is refused when empty or over the limit", () => {
  expect(wholeText('{\r\n\t"a": " x "\r\n}\r\n', "field.thisFile", 1024 * 1024)).toBe(
    '{\r\n\t"a": " x "\r\n}\r\n',
  );
  expect(() => wholeText("", "field.thisFile", 1024 * 1024)).toThrow("This file is empty.");
  expect(() => wholeText(7, "field.thisFile", 1024 * 1024)).toThrow("This file is empty.");
  expect(() => wholeText("a".repeat(1024 * 1024 + 1), "field.thisFile", 1024 * 1024)).toThrow(
    "This file is larger than 1 MB. Split it into smaller files.",
  );
  expect(() => wholeText("ề".repeat(400_000), "field.thisFile", 1024 * 1024)).toThrow(
    "This file is larger than 1 MB.",
  );
});
