import * as fc from "fast-check";
import { expect, test } from "vitest";
import { foldTag, matchesTags, readTagFilter, readTags, TAGS_PER_KEY, TagError } from "./tags";

const filterOf = (text: string) => {
  const filter = readTagFilter(text);
  if (filter === null) throw new Error(`no filter in ${text}`);
  return filter;
};

const tag = fc.stringMatching(/^[a-zA-Z0-9][a-zA-Z0-9._ -]{0,12}[a-zA-Z0-9]$/);

test("tags are trimmed, and two spellings of one tag count once", () => {
  expect(readTags([" iOS ", "ios", "", "release-2.1"])).toEqual(["iOS", "release-2.1"]);
});

test.each(["-old", "a,b", "rel*", "x\u0000", "y".repeat(61)])("%j is refused as a tag", (bad) => {
  expect(() => readTags([bad])).toThrow(TagError);
});

test("a key with too many tags is refused", () => {
  const many = Array.from({ length: TAGS_PER_KEY + 1 }, (_unused, index) => `t${index}`);
  expect(() => readTags(many)).toThrow("A key has at most 20 tags.");
});

test("a filter takes names, beginnings and exclusions", () => {
  const filter = filterOf("ios, release-*, -old");
  expect(matchesTags(["iOS"], filter)).toBe(true);
  expect(matchesTags(["release-2"], filter)).toBe(true);
  expect(matchesTags(["release-2", "old"], filter)).toBe(false);
  expect(matchesTags(["android"], filter)).toBe(false);
  expect(matchesTags([], filter)).toBe(false);
});

test("an exclusion alone keeps everything else, and -* keeps keys without a tag", () => {
  expect(matchesTags([], filterOf("-old"))).toBe(true);
  expect(matchesTags(["old"], filterOf("-old"))).toBe(false);
  expect(matchesTags([], filterOf("-*"))).toBe(true);
  expect(matchesTags(["new"], filterOf("-*"))).toBe(false);
});

test("an empty filter is no filter", () => {
  expect(readTagFilter(" , ")).toBeNull();
});

test("a key always matches a filter for its own tag and never one that excludes it", async () => {
  await fc.assert(
    fc.property(fc.uniqueArray(tag, { minLength: 1, maxLength: 6, selector: foldTag }), (tags) => {
      const [own = ""] = tags;
      expect(matchesTags(tags, filterOf(own.toUpperCase()))).toBe(true);
      expect(matchesTags(tags, filterOf(`${own.slice(0, 1)}*`))).toBe(true);
      expect(matchesTags(tags, filterOf(`-${own}`))).toBe(false);
    }),
  );
});
