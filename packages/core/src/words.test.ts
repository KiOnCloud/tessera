import { describe, expect, test } from "vitest";
import { countWords } from "./words";

describe("countWords", () => {
  test.each([
    ["", "en", 0],
    ["  …  ", "en", 0],
    ["Save changes", "en", 2],
    ["Don't stop — now!", "en", 3],
    ["Lưu thay đổi", "vi", 3],
    ["Click <b class='x'>here</b><br/>now", "en", 3],
    ["Hi {name}", "en", 2],
    ["5 < 6 and 7 > 6", "en", 5],
  ])("%j in %s has %i words", (text, lang, words) => {
    expect(countWords(text, lang)).toBe(words);
  });

  test("finds words in a language written without spaces", () => {
    expect(countWords("変更を保存", "ja")).toBeGreaterThan(1);
  });

  test("still counts when a project uses a language code nobody knows", () => {
    expect(countWords("one two", "not_a_language")).toBe(2);
  });
});
