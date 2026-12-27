import { expect, test } from "vitest";
import arbEn from "../../fixtures/arb/app_en.arb?raw";
import { arb, localeOf } from "./arb";
import { textNode } from "./json-text";
import { DEFAULT_LAYOUT } from "./types";

test("messages carry their description as context and keep their other attributes", () => {
  const { entries, layout } = arb.parse(arbEn);
  expect(entries.map((entry) => [entry.name, entry.context])).toEqual([
    ["orderReadyNote", "Push notification body"],
    ["checkoutPay", "Primary button on checkout"],
    ["cartItems", "Cart summary line"],
    ["appName", undefined],
    ["signOut", undefined],
  ]);
  expect(entries[2]?.meta?.map(([name]) => name)).toEqual(["type", "description", "placeholders"]);
  expect(entries[3]?.meta).toEqual([]);
  expect(entries[4]?.meta).toBeUndefined();
  expect(localeOf(layout.head)).toBe("en");
  expect(layout.head.map(([name]) => name)).toEqual(["@@locale", "@@last_modified"]);
});

test("a changed context is written in the place of the old description", () => {
  const { entries, layout } = arb.parse(arbEn);
  const edited = entries.map((entry) =>
    entry.name === "cartItems" ? { ...entry, context: "Line under the cart icon" } : entry,
  );
  expect(arb.serialize(edited, layout)).toBe(
    arbEn.replace("Cart summary line", "Line under the cart icon"),
  );
});

test("a context added to a message without attributes becomes its description", () => {
  expect(
    arb.serialize([{ name: "signOut", text: "Sign out", context: "Menu item" }], DEFAULT_LAYOUT),
  ).toBe('{\n  "signOut": "Sign out",\n  "@signOut": {\n    "description": "Menu item"\n  }\n}\n');
});

test("a context that was removed takes the description out of the file", () => {
  const meta = arb.parse(arbEn).entries[0]?.meta;
  const written = arb.serialize([{ name: "orderReadyNote", text: "Ready", meta }], DEFAULT_LAYOUT);
  expect(written).not.toContain("description");
  expect(written).toContain('"placeholders"');
});

test("attributes without a message, and globals after the first message, move to the end", () => {
  const parsed = arb.parse('{"a": "A", "@@x": "1", "@ghost": {"description": "?"}, "b": "B"}');
  expect(parsed.entries.map((entry) => entry.name)).toEqual(["a", "b"]);
  expect(parsed.layout.tail.map(([name]) => name)).toEqual(["@@x", "@ghost"]);
  expect(arb.serialize(parsed.entries, parsed.layout)).toBe(
    '{"a":"A","b":"B","@@x":"1","@ghost":{"description":"?"}}',
  );
});

test("a message whose value is not text is refused by name", () => {
  expect(() => arb.parse('{"count": 3}')).toThrow('The value of "count" is not text.');
});

test("a key that starts with @ cannot be written to an ARB file", () => {
  expect(() => arb.serialize([{ name: "@home", text: "x" }], DEFAULT_LAYOUT)).toThrow(
    '"@home" cannot be a key in an ARB file',
  );
});

test("a translation file is written with only its locale and its messages", () => {
  const layout = {
    ...DEFAULT_LAYOUT,
    head: [["@@locale", textNode("vi")] as [string, ReturnType<typeof textNode>]],
  };
  expect(arb.serialize([{ name: "appName", text: "Kopi" }], layout)).toBe(
    '{\n  "@@locale": "vi",\n  "appName": "Kopi"\n}\n',
  );
});
