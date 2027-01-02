import { describe, expect, test } from "vitest";
import {
  comparePlaceholders,
  extractPlaceholders,
  findBraces,
  findI18next,
  findPrintf,
  type PlaceholderSyntax,
} from "./placeholders";

const tokens = (text: string, syntax: PlaceholderSyntax) =>
  extractPlaceholders(text, syntax).map((placeholder) => placeholder.token);

describe("single braces", () => {
  test.each([
    ["Pay {amount}", ["{amount}"]],
    ["{greeting}, {name}!", ["{greeting}", "{name}"]],
    ["Ready at { store }", ["{store}"]],
    ["{count, number} cups on {day, date, short}", ["{count}", "{day}"]],
    ["{user.name} and {first_name}", ["{user.name}", "{first_name}"]],
    ["{tên} đã đặt hàng", ["{tên}"]],
    ["No placeholders here", []],
    ["Empty {} and {1abc} are not placeholders", []],
    ["Use '{name}' to show the name", []],
    ["l'{name} est prêt", ["{name}"]],
    ["Lone braces { like these } stay plain text", []],
    ["Spaces inside { name } are allowed", ["{name}"]],
  ])("%s", (text, expected) => {
    expect(findBraces(text).map((found) => found.token)).toEqual(expected);
  });

  test("a placeholder reports where it sits in the text", () => {
    expect(findBraces("Pay {amount} now")).toEqual([
      { token: "{amount}", start: 4, end: 12, counted: false },
    ]);
  });
});

describe("double braces", () => {
  test.each([
    ["Hello {{name}}", ["{{name}}"]],
    ["{{ count }} items", ["{{count}}"]],
    ["{{- html}} is not escaped", ["{{html}}"]],
    ["{{price, currency}} per cup", ["{{price}}"]],
    ["{{user.name}} joined", ["{{user.name}}"]],
    ["{{}} and {{ }} are empty", []],
    ["{name} is a single brace", []],
  ])("%s", (text, expected) => {
    expect(findI18next(text).map((found) => found.token)).toEqual(expected);
  });
});

describe("printf", () => {
  test.each([
    ["%s has %d cups", ["%s", "%d"]],
    ["%1$s paid %2$d", ["%1$s", "%2$d"]],
    ["Total: %.2f", ["%f"]],
    ["%5d rows, %-10s", ["%d", "%s"]],
    ["Hello %@", ["%@"]],
    ["100%% done", []],
    ["Save 20% today", []],
    ["10%discount and 50%s", []],
    ["%ds ago", ["%d"]],
  ])("%s", (text, expected) => {
    expect(findPrintf(text).map((found) => found.token)).toEqual(expected);
  });
});

describe("a file format decides which syntaxes count", () => {
  test("ARB reads single braces only", () => {
    expect(tokens("{name} paid %s", "icu")).toEqual(["{name}"]);
  });

  test("JSON reads double braces, single braces and printf, in text order", () => {
    expect(tokens("%s: {{count}} for {name}", "json")).toEqual(["%s", "{{count}}", "{name}"]);
  });

  test("a double brace is not also counted as a single brace", () => {
    expect(tokens("Hello {{name}}", "json")).toEqual(["{{name}}"]);
  });

  test("no syntax means no placeholders", () => {
    expect(tokens('{"amount": {value}} %s', "none")).toEqual([]);
  });

  test("a plural reports its variables, including those inside branches", () => {
    const text = "{count, plural, one {{name} has # cup} other {{name} has # cups}}";
    expect(tokens(text, "icu")).toEqual(["{count}", "{name}", "{name}"]);
    expect(tokens(text, "json")).toEqual(["{count}", "{name}", "{name}"]);
  });

  test("a broken plural still reports its own variable and the braces that can be read", () => {
    expect(tokens("{count, plural, one {# cup} for {name}", "icu")).toEqual(["{count}", "{name}"]);
  });
});

describe("comparing a translation with its source", () => {
  const compare = (source: string, target: string, syntax: PlaceholderSyntax = "json") =>
    comparePlaceholders(extractPlaceholders(source, syntax), extractPlaceholders(target, syntax));

  test("the same placeholders in another order match", () => {
    expect(compare("{greeting}, {name}", "{name}さん、{greeting}")).toEqual({
      missing: [],
      extra: [],
    });
  });

  test("a named placeholder may be repeated", () => {
    expect(compare("{name} paid", "{name}, {name} đã trả")).toEqual({ missing: [], extra: [] });
  });

  test("a missing and an unknown placeholder are both reported", () => {
    expect(compare("Ready at {store}", "Sẵn sàng tại {shop}")).toEqual({
      missing: ["{store}"],
      extra: ["{shop}"],
    });
  });

  test("a double brace cannot be replaced by a single brace", () => {
    expect(compare("Hello {{name}}", "Xin chào {name}")).toEqual({
      missing: ["{{name}}"],
      extra: ["{name}"],
    });
  });

  test("printf placeholders without a position are counted", () => {
    expect(compare("%s and %s", "%s")).toEqual({ missing: ["%s"], extra: [] });
    expect(compare("%s", "%s %s")).toEqual({ missing: [], extra: ["%s"] });
    expect(compare("%1$s and %2$s", "%2$s, %1$s, %1$s")).toEqual({ missing: [], extra: [] });
    expect(compare("%s has %d files", "%2$d tệp của %1$s")).toEqual({ missing: [], extra: [] });
    expect(compare("%s has %d files", "%2$s tệp của %1$s")).toEqual({
      missing: ["%2$d"],
      extra: ["%2$s"],
    });
  });
});

test.each([
  ["Save {0} of {1}", ["{0}", "{1}"]],
  ["Total {0:N2} on {1,10}", ["{0}", "{1}"]],
  ["%lld files, %1$@ and %u", ["%lld", "%1$@", "%u"]],
  ["%ld of %zu", ["%ld", "%zu"]],
])("%s has the placeholders .NET, Java and Apple write", (text, tokens) => {
  expect(extractPlaceholders(text, "json").map(({ token }) => token)).toEqual(tokens);
});
