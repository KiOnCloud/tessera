import { readFileSync } from "node:fs";
import { expect, test } from "vitest";
import {
  contrast,
  findContrastProblems,
  inTheme,
  MINIMUM_RATIO,
  parseColor,
  readTokens,
} from "./check-tile-contrast.mjs";

const tokens = readFileSync(new URL("../apps/web/src/styles/tokens.css", import.meta.url), "utf8");

/**
 * @param {string} name
 * @param {string} value
 */
const withToken = (name, value) => {
  const current = readTokens(tokens).get(name);
  if (current === undefined) throw new Error(`no token ${name}`);
  return tokens.replace(`${name}: ${current};`, `${name}: ${value};`);
};

test("black on white is 21:1 and a colour against itself is 1:1", () => {
  expect(contrast(parseColor("#000000"), parseColor("#ffffff"))).toBeCloseTo(21, 5);
  expect(contrast(parseColor("#7eddb8"), parseColor("rgba(126, 221, 184, 1)"))).toBeCloseTo(1, 5);
});

test("every tile style in the stylesheet tokens keeps its text readable", () => {
  expect(findContrastProblems(tokens)).toEqual([]);
});

test("there are eight language colours, one for each colour slot of the board", () => {
  const languages = [...readTokens(tokens).keys()].filter((name) =>
    /^--color-language-\d+$/.test(name),
  );
  expect(languages).toHaveLength(8);
});

test("a language colour too dark for dark text is reported with the tile it breaks", () => {
  const problems = findContrastProblems(withToken("--color-language-3", "#3a6b58"));

  expect(problems.map((problem) => problem.what)).toContain(
    "approved tile text on --color-language-3 (light)",
  );
  expect(problems.every((problem) => problem.ratio < MINIMUM_RATIO)).toBe(true);
});

test("a colour that fails in the dark theme only is reported for that theme", () => {
  const problems = findContrastProblems(
    withToken("--color-text-muted", "light-dark(#4b4459, #4b4459)"),
  );

  expect(problems.map((problem) => problem.what)).toContain("quiet text on the page (dark)");
  expect(problems.map((problem) => problem.what)).not.toContain("quiet text on the page (light)");
});

test("a pair of colours is read for one theme at a time", () => {
  expect(inTheme("light-dark(#ffffff, rgba(0, 0, 0, 0.5))", "light")).toBe("#ffffff");
  expect(inTheme("light-dark(#ffffff, rgba(0, 0, 0, 0.5))", "dark")).toBe("rgba(0, 0, 0, 0.5)");
  expect(inTheme("#123456", "dark")).toBe("#123456");
});

test("dimming filtered-out tiles as far as the first design did makes their text unreadable", () => {
  const problems = findContrastProblems(withToken("--tile-dimmed-opacity", "0.45"));

  expect(problems.map((problem) => problem.what)).toContain(
    "missing tile label, dimmed by a status filter (light)",
  );
});

test("a colour the check cannot read stops it instead of passing", () => {
  expect(() => findContrastProblems(withToken("--color-language-1", "gold"))).toThrow(
    '"gold" is not a #rrggbb or rgba() colour',
  );
});
