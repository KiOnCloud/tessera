import { expect, test } from "vitest";
import { jsonNested } from "./json-nested";
import { DEFAULT_LAYOUT } from "./types";

const file = `{
  "home": {
    "title": "Home",
    "menu": {
      "open": "Open"
    }
  },
  "app": "Kopi"
}
`;

test("levels are joined with dots, in file order", () => {
  expect(jsonNested.parse(file).entries).toEqual([
    { name: "home.title", text: "Home" },
    { name: "home.menu.open", text: "Open" },
    { name: "app", text: "Kopi" },
  ]);
});

test("entries are grouped back into levels where each group first appears", () => {
  expect(
    jsonNested.serialize(
      [
        { name: "home.title", text: "Home" },
        { name: "app", text: "Kopi" },
        { name: "home.menu.open", text: "Open" },
      ],
      DEFAULT_LAYOUT,
    ),
  ).toBe(file);
});

test("a key with a dot in its own name is refused, because it could not be told from a level", () => {
  expect(() => jsonNested.parse('{"home": {"v1.2": "x"}}')).toThrow(
    'The key "home.v1.2" contains a dot, which a nested file uses to separate levels. Import this file as Flat JSON, or rename the key.',
  );
});

test("a value that is not text is refused by its full name", () => {
  expect(() => jsonNested.parse('{"home": {"count": 3}}')).toThrow(
    'The value of "home.count" is not text.',
  );
});

test("a name that is both a text and a group cannot be written", () => {
  const clash =
    '"home" is a text and also a group of keys such as "home.title", which a nested file cannot hold. Rename one of them, or use Flat JSON.';
  expect(() =>
    jsonNested.serialize(
      [
        { name: "home", text: "Home" },
        { name: "home.title", text: "Title" },
      ],
      DEFAULT_LAYOUT,
    ),
  ).toThrow(clash);
  expect(() =>
    jsonNested.serialize(
      [
        { name: "home.title", text: "Title" },
        { name: "home", text: "Home" },
      ],
      DEFAULT_LAYOUT,
    ),
  ).toThrow('"home" is a text and also a group of keys');
});

test("an empty group is dropped, which the import preview reports as a formatting change", () => {
  const parsed = jsonNested.parse('{\n  "a": "x",\n  "empty": {}\n}\n');
  expect(parsed.entries).toEqual([{ name: "a", text: "x" }]);
  expect(jsonNested.serialize(parsed.entries, parsed.layout)).toBe('{\n  "a": "x"\n}\n');
});
