import { expect, test } from "vitest";
import { findUndefinedTokens } from "./check-style-tokens.mjs";

test("a token that no stylesheet or component sets is reported with its file", () => {
  expect(
    findUndefinedTokens([
      { file: "tokens.css", text: ":root { --color-bg: #fff; }" },
      { file: "app.css", text: "a { color: var(--color-bg); border-color: var(--color-line); }" },
    ]),
  ).toEqual([{ file: "app.css", token: "--color-line" }]);
});

test("a token set by a component or given a fallback value is accepted", () => {
  expect(
    findUndefinedTokens([
      { file: "chip.tsx", text: 'style={{ "--percent": "4%" }}' },
      { file: "app.css", text: "a { width: var(--percent); height: var(--size, 4px); }" },
    ]),
  ).toEqual([]);
});
