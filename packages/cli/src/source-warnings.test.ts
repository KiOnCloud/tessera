import { expect, test } from "vitest";
import { sourceWarnings } from "./source-warnings";

test("well-formed source strings raise nothing", () => {
  expect(
    sourceWarnings([
      { name: "greeting", text: "Hello, {{name}}" },
      { name: "count", text: "{count, plural, one {# item} other {# items}}" },
    ]),
  ).toEqual([]);
});

test("a plural without its other branch and an empty text are named by key", () => {
  expect(
    sourceWarnings([
      { name: "count", text: "{count, plural, one {# item}}" },
      { name: "blank", text: "  " },
    ]),
  ).toEqual([
    'count: Every plural or select needs an "other" branch. Translations of it cannot be checked until it is fixed.',
    "blank: the source text is empty.",
  ]);
});
