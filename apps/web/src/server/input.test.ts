import { expect, test } from "vitest";
import { fields, InputError, oneOf, text, textList } from "./input";

test("a body that is not an object is refused", () => {
  for (const body of [null, "x", 3, ["a"]]) {
    expect(() => fields(body)).toThrow(InputError);
  }
  expect(fields({ name: "Acme" })).toEqual({ name: "Acme" });
});

test("text must be a non-blank string within its length", () => {
  expect(text("Acme", "Name")).toBe("Acme");
  expect(() => text("  ", "Name")).toThrow("Name is required.");
  expect(() => text(7, "Name")).toThrow("Name is required.");
  expect(() => text("abcdef", "Name", 5)).toThrow("Name must be at most 5 characters.");
});

test("a list holds only text and has a size limit", () => {
  expect(textList(["vi", "ja"], "Languages")).toEqual(["vi", "ja"]);
  expect(() => textList("vi", "Languages")).toThrow("Languages must be a list");
  expect(() => textList(["vi", 3], "Languages")).toThrow("Languages is required.");
  expect(() => textList(["a", "b", "c"], "Languages", 2)).toThrow("at most 2 items");
});

test("a choice outside the options is refused with the options named", () => {
  expect(oneOf("owner", ["owner", "translator"], "Role")).toBe("owner");
  expect(() => oneOf("admin", ["owner", "translator"], "Role")).toThrow(
    "Role must be one of: owner, translator.",
  );
});
