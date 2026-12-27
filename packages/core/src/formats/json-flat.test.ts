import { expect, test } from "vitest";
import { jsonFlat } from "./json-flat";
import { DEFAULT_LAYOUT } from "./types";

test("every key becomes an entry, in file order", () => {
  const { entries, layout } = jsonFlat.parse(
    '{\n  "home.title": "Home",\n  "404": "",\n  "a": "A"\n}\n',
  );
  expect(entries).toEqual([
    { name: "home.title", text: "Home" },
    { name: "404", text: "" },
    { name: "a", text: "A" },
  ]);
  expect(layout).toEqual(DEFAULT_LAYOUT);
});

test("a group of keys is refused with the format to use instead", () => {
  expect(() => jsonFlat.parse('{"home": {"title": "Home"}}')).toThrow(
    '"home" holds a group of keys, which a flat file cannot have. Import this file as Nested JSON.',
  );
});

test("a value that is not text is refused by name", () => {
  expect(() => jsonFlat.parse('{"count": 3}')).toThrow('The value of "count" is not text.');
  expect(() => jsonFlat.parse('{"list": ["a"]}')).toThrow('The value of "list" is not text.');
});

test("a key written twice is refused", () => {
  expect(() => jsonFlat.parse('{"a": "x", "a": "y"}')).toThrow(
    'The key "a" appears more than once.',
  );
});

test("entries are written with the given layout", () => {
  expect(
    jsonFlat.serialize(
      [
        { name: "a", text: 'say "hi"' },
        { name: "b", text: "line\nbreak" },
      ],
      { ...DEFAULT_LAYOUT, indent: "\t", newline: "\r\n" },
    ),
  ).toBe('{\r\n\t"a": "say \\"hi\\"",\r\n\t"b": "line\\nbreak"\r\n}\r\n');
});
