import * as fc from "fast-check";
import { describe, expect, test } from "vitest";
import type { GlossaryTerm } from "./glossary";
import {
  type Claim,
  checkReading,
  lettersApart,
  type Mistake,
  mistakesIn,
  mistakesStillIn,
  passagesOf,
} from "./reading";

const claim = (wrong: string, right: string, kind = "spelling"): Claim => ({
  wrong,
  right,
  kind,
  why: "Wrong word.",
});

type Read = { lang?: string; source?: string; glossary?: GlossaryTerm[] };

function read(
  text: string,
  claims: readonly Claim[],
  { lang = "en", source = "", glossary = [] }: Read = {},
): Mistake[] {
  return mistakesIn(
    passagesOf(text, lang, "icu").map((passage) => ({ passage, claims })),
    { lang, source, glossary },
  );
}

const corrections = (mistakes: readonly Mistake[]) =>
  mistakes.map(({ wrong, right }) => [wrong, right]);

const term = (text: string): GlossaryTerm => ({
  term: text,
  kind: "keep",
  caseSensitive: false,
  translations: {},
});

describe("passages", () => {
  test("a plain text is one passage", () => {
    expect(passagesOf("Save the file", "en", "icu")).toMatchObject([
      { text: "Save the file", when: null },
    ]);
  });

  test("each branch is a passage that says when it is shown", () => {
    const passages = passagesOf(
      "{count, plural, one {# new file} other {# new files}} today",
      "en",
      "icu",
    );
    expect(passages.map(({ text }) => text)).toEqual(["# new file today", "# new files today"]);
    expect(passages.every(({ when }) => when?.startsWith("count is the number"))).toBe(true);
  });

  test("a text without words has nothing to read", () => {
    expect(passagesOf("{name}: 24%", "en", "icu")).toEqual([]);
    expect(passagesOf("", "en", "icu")).toEqual([]);
  });

  test("a broken message is not read", () => {
    expect(passagesOf("{count, plural, one {a}", "en", "icu")).toEqual([]);
  });
});

describe("what AI claims is believed only when the text shows it", () => {
  test("a wrong word is placed where it stands, and narrowed to what differs", () => {
    expect(read("Please recieve the file", [claim("recieve the", "receive the")])).toEqual([
      {
        kind: "spelling",
        wrong: "recieve",
        right: "receive",
        why: "Wrong word",
        start: 7,
        end: 14,
        certain: true,
      },
    ]);
  });

  test("the same wrong word is found everywhere it stands", () => {
    const found = read("Teh file and teh folder, teh end", [claim("teh", "the")]);
    expect(found.map(({ start }) => start)).toEqual([13, 25]);
  });

  test.each([
    ["words that are not in the text", "Save the file", claim("sava", "save")],
    ["a part of a longer word", "Unsaveable", claim("save", "safe")],
    ["another kind of remark", "Save the file", claim("file", "document", "wording")],
    ["a different word", "Save the file", claim("file", "document")],
    ["no change", "Save the file", claim("file", "file")],
    ["capital letters", "save the File", claim("File", "file")],
    ["a hyphen", "Your e-mail address", claim("e-mail", "email")],
    ["an abbreviation", "Open the PFD now", claim("PFD", "PDF")],
    ["a name inside a placeholder", "Hello {nmae}", claim("nmae", "name")],
    ["new code", "Save the fil", claim("fil", "{file}")],
  ])("%s is dropped", (_, text, given) => {
    expect(read(text, [given])).toEqual([]);
  });

  test("a word the source has too is a name", () => {
    const given = [claim("Tesera", "Tessera")];
    expect(read("Tesera öffnen", given, { lang: "de", source: "Open Tesera" })).toEqual([]);
    expect(read("Tesera öffnen", given, { lang: "de", source: "Open it" })).toHaveLength(1);
  });

  test("a term of the glossary is right as it is", () => {
    const given = [claim("Kwick", "Quick")];
    expect(read("Kwick save", given, { glossary: [term("Kwick")] })).toEqual([]);
    expect(read("Kwick save", given)).toHaveLength(1);
  });

  test("both places for a Vietnamese tone mark are right", () => {
    expect(read("Hủy tài khoản", [claim("Hủy", "Huỷ")], { lang: "vi" })).toEqual([]);
    expect(
      corrections(read("Lưu thai đổi", [claim("thai đổi", "thay đổi")], { lang: "vi" })),
    ).toEqual([["thai", "thay"]]);
  });

  test("a language without spaces is corrected too", () => {
    const text = "ファイルを保存しすた";
    expect(corrections(read(text, [claim("しすた", "しました")], { lang: "ja" }))).not.toEqual([]);
  });

  test("grammar that is wrong in one branch only is shown, but not corrected for both", () => {
    const text = "{count, plural, one {# file} other {# files}} is ready";
    const [one, other] = passagesOf(text, "en", "icu");
    if (one === undefined || other === undefined) throw new Error("two passages expected");
    const found = mistakesIn(
      [
        { passage: one, claims: [] },
        { passage: other, claims: [claim("is ready", "are ready", "grammar")] },
      ],
      { lang: "en", source: "", glossary: [] },
    );
    expect(found).toMatchObject([{ wrong: "is", right: "are", certain: false }]);
    expect(checkReading({ text, mistakes: found }, text)[0]?.edits).toBeUndefined();
  });
});

describe("a reading stays useful while someone types", () => {
  const text = "Please recieve the file";
  const mistakes = read(text, [claim("recieve", "receive")]);

  test("a change elsewhere keeps the mistake at its new place", () => {
    const inside = "Please now recieve the file";
    expect(mistakesStillIn({ text, mistakes }, inside)).toMatchObject([{ start: 11, end: 18 }]);
    const longer = "Please recieve the file today";
    expect(mistakesStillIn({ text, mistakes }, longer)).toEqual(mistakes);
    const before = `Dao, ${text}`;
    expect(mistakesStillIn({ text, mistakes }, before)).toMatchObject([{ start: 12, end: 19 }]);
  });

  test("a mistake is gone once it is corrected", () => {
    expect(mistakesStillIn({ text, mistakes }, "Please receive the file")).toEqual([]);
  });

  test("a mistake that became part of another word is gone", () => {
    expect(mistakesStillIn({ text, mistakes }, "Please recieved the file")).toEqual([]);
  });

  test("whatever the text becomes, a mistake is reported only where its words stand", async () => {
    await fc.assert(
      fc.property(fc.string(), fc.string(), (before, after) => {
        const now = `${before}recieve${after}`;
        for (const { start, end, wrong } of mistakesStillIn({ text, mistakes }, now)) {
          expect(now.slice(start, end)).toBe(wrong);
        }
      }),
    );
  });
});

test("the finding says what is wrong, what is right and why, and corrects every place", () => {
  const text = "Fix teh file and teh folder";
  const [finding, ...others] = checkReading(
    { text, mistakes: read(text, [claim("teh", "the")]) },
    text,
  );
  expect(others).toEqual([]);
  expect(finding).toEqual({
    check: "spelling",
    detail: "spelling: teh → the",
    problem: '"teh" should be "the": Wrong word',
    edits: [
      { start: 4, end: 7, text: "the" },
      { start: 17, end: 20, text: "the" },
    ],
  });
});

test.each([
  ["", "", 0],
  ["abc", "", 3],
  ["kitten", "sitting", 3],
  ["receive", "recieve", 2],
])("%s and %s are %i letters apart", (a, b, apart) => {
  expect(lettersApart(a, b)).toBe(apart);
});
