import { expect, test } from "vitest";
import { parseLanguageTags } from "./language-tags";

test("codes are trimmed and repeated codes are dropped", () => {
  expect(parseLanguageTags([" vi", "ja", "vi", "", "pt-BR"])).toEqual(["vi", "ja", "pt-BR"]);
});

test("a value that is not a language code is refused by name", () => {
  expect(() => parseLanguageTags(["vi", "tiếng Nhật"])).toThrow(
    '"tiếng Nhật" is not a language code',
  );
});
