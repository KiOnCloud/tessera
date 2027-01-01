import { expect, test } from "vitest";
import { matchLanguage } from "./languages";

test.each([
  ["vi", ["vi", "ja"], "vi"],
  ["VI", ["vi"], "vi"],
  ["vi-VN", ["vi"], "vi"],
  ["pt", ["pt-BR"], "pt-BR"],
  ["pt-PT", ["pt-BR"], null],
  ["pt", ["pt-BR", "pt-PT"], null],
  ["zh-TW", ["zh"], null],
  ["ko", ["vi"], null],
])("%s among %j is %s", (tag, languages, expected) => {
  expect(matchLanguage(tag, languages)).toBe(expected);
});
