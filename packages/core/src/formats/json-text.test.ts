import { describe, expect, test } from "vitest";
import { readJson, readObject, readStyle, writeJson } from "./json-text";

const failure = (text: string) => {
  try {
    readJson(text);
  } catch (error) {
    return error instanceof Error ? error.message : "";
  }
  return "no error";
};

describe("reading", () => {
  test("members keep the order of the file, including keys that look like numbers", () => {
    expect(readObject('{"b": "x", "404": "y", "a": "z"}').map(([name]) => name)).toEqual([
      "b",
      "404",
      "a",
    ]);
  });

  test("a key written twice is kept twice, so a format can refuse it", () => {
    expect(readObject('{"a": "x", "a": "y"}')).toHaveLength(2);
  });

  test("escapes are decoded", () => {
    expect(readJson('"a\\n\\t\\"\\\\\\/\\u00e9\\ud83d\\ude00"')).toEqual({
      type: "string",
      value: 'a\n\t"\\/é😀',
    });
  });

  test("numbers, booleans and null keep the text they were written with", () => {
    expect(readJson("[1.50, -2e3, true, false, null]")).toEqual({
      type: "array",
      items: ["1.50", "-2e3", "true", "false", "null"].map((raw) => ({ type: "literal", raw })),
    });
  });

  test("a byte order mark is skipped", () => {
    expect(readObject('\uFEFF{"a": "x"}')).toHaveLength(1);
  });

  test.each([
    ['{\n  "a": "x"\n  "b": "y"\n}', 'Line 3, column 3: expected "," or "}" but found "\\"".'],
    ['{\n  "a": "x",\n}', 'Line 3, column 1: expected a key in quotes but found "}".'],
    ['{"a" "x"}', 'Line 1, column 6: expected ":" after the key "a" but found "\\"".'],
    ['{"a": "x', "Line 1, column 7: this text is never closed with a quote."],
    ['{"a": "x\ny"}', "Line 1, column 9: a line break inside text must be written as \\n."],
    ['{"a": tru}', 'Line 1, column 7: expected a value but found "t".'],
    ['{"a": "\\x"}', "Line 1, column 8: \\x is not an escape that JSON knows."],
    ['{"a": "x"} trailing', 'Line 1, column 12: expected the end of the file but found "t".'],
    ['{"a": "x"', 'Line 1, column 10: expected "," or "}" but found the end of the file.'],
    ["", "Line 1, column 1: expected a value but found the end of the file."],
  ])("a broken file says where and what: %j", (text, message) => {
    expect(failure(text)).toBe(message);
  });

  test("a file nested absurdly deep is refused instead of crashing", () => {
    expect(failure("[".repeat(5000))).toMatch(/nests more than 64 levels deep/);
  });

  test("a file that is not an object is refused", () => {
    expect(() => readObject('["a"]')).toThrow("The file must be one JSON object");
  });
});

describe("the style of a file", () => {
  test.each([
    ['{\n  "a": "x"\n}\n', { indent: "  ", newline: "\n", finalNewline: true, bom: false }],
    ['{\r\n\t"a": "x"\r\n}', { indent: "\t", newline: "\r\n", finalNewline: false, bom: false }],
    [
      '\uFEFF{\n    "a": "x"\n}\n',
      { indent: "    ", newline: "\n", finalNewline: true, bom: true },
    ],
    ['{"a":"x"}', { indent: "", newline: "\n", finalNewline: false, bom: false }],
  ])("%j", (text, style) => {
    expect(readStyle(text)).toEqual(style);
    expect(writeJson(readObject(text), readStyle(text))).toBe(text);
  });
});

describe("writing", () => {
  test("nested objects and arrays are indented one level each; empty ones stay closed", () => {
    const members = readObject('{"a":{"b":[1,{"c":"x"}],"d":{},"e":[]}}');
    expect(
      writeJson(members, { indent: "  ", newline: "\n", finalNewline: true, bom: false }),
    ).toBe(
      '{\n  "a": {\n    "b": [\n      1,\n      {\n        "c": "x"\n      }\n    ],\n    "d": {},\n    "e": []\n  }\n}\n',
    );
  });
});
