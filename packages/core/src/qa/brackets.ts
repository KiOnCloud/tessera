import type { Edit, Finding } from "./finding";
import { writesWithoutSpaces } from "./language-rules";
import type { PlaceholderSyntax } from "./placeholders";
import { HOLE, type TextPair, type VisibleText } from "./visible-text";

type Shape = "( )" | "[ ]" | "{ }";
type BracketPair = { shape: Shape; start: number; end: number };
type LoneBracket = { sign: string; isOpening: boolean };
type Brackets = { pairs: BracketPair[]; lone: LoneBracket[] };

const closingOf: Readonly<Record<string, string>> = {
  "(": ")",
  "（": "）",
  "[": "]",
  "［": "］",
  "【": "】",
  "〔": "〕",
  "{": "}",
};
const shapes: readonly { shape: Shape; signs: string }[] = [
  { shape: "( )", signs: "()（）" },
  { shape: "[ ]", signs: "[]［］【】〔〕" },
  { shape: "{ }", signs: "{}" },
];
const bracketPattern = /[()（）[\]［］【】〔〕{}]/g;
const shapeOf = new Map(
  shapes.flatMap(({ shape, signs }) => [...signs].map((sign) => [sign, shape])),
);

const isFace = (before: string) => /[:;=]['-]?$/.test(before);
const isListMarker = (before: string) => /(?:^|[\s(])[\p{L}\p{N}]{1,2}$/u.test(before);

function findBrackets(plain: string, syntax: PlaceholderSyntax): Brackets {
  const pairs: BracketPair[] = [];
  const lone: LoneBracket[] = [];
  const open: { sign: string; shape: Shape; start: number }[] = [];
  const text =
    syntax === "none"
      ? plain
      : plain.replace(/'[{}][^']*'/g, (quoted) => " ".repeat(quoted.length));
  for (const match of text.matchAll(bracketPattern)) {
    const sign = match[0];
    const start = match.index;
    const shape = shapeOf.get(sign);
    if (shape === undefined || (shape === "{ }" && syntax === "none")) continue;
    const before = text.slice(Math.max(0, start - 3), start);
    if (open.length === 0 && isFace(before)) continue;
    if (Object.hasOwn(closingOf, sign)) {
      open.push({ sign, shape, start });
      continue;
    }
    const last = open.at(-1);
    if (last?.shape === shape) {
      pairs.push({ shape, start: last.start, end: start + 1 });
      open.pop();
    } else if (shape === "{ }" || !isListMarker(before)) {
      lone.push({ sign, isOpening: false });
    }
  }
  return { pairs, lone: [...lone, ...open.map(({ sign }) => ({ sign, isOpening: true }))] };
}

const longestEnding = 16;
const longestGloss = 40;

function isWordEnding(plain: string, { start, end }: BracketPair): boolean {
  if (end - start > longestEnding) return false;
  const inside = plain.slice(start + 1, end - 1);
  if (/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u.test(inside)) return false;
  if (/^\p{Script=Hangul}{1,2}$/u.test(inside)) return true;
  return (
    /^[-~/]?\p{L}{1,5}(?:[-/|,]\s?-?\p{L}{1,5})*$/u.test(inside) &&
    (inside.startsWith("-") ||
      new RegExp(`[\\p{L}\\p{M}\\p{N}${HOLE}]`, "u").test(plain[start - 1] ?? ""))
  );
}

function repeatsSource(plain: string, { start, end }: BracketPair, source: string): boolean {
  if (end - start > longestGloss) return false;
  const inside = plain.slice(start + 1, end - 1).toLowerCase();
  const words = inside.match(/[\p{L}\p{N}]+/gu) ?? [];
  return (
    inside.startsWith("&") || (words.length > 0 && words.every((word) => source.includes(word)))
  );
}

function closeAtEnd(source: VisibleText, target: VisibleText, sign: string): Edit[] | undefined {
  const closing = closingOf[sign];
  if (closing === undefined || !/[)\]）］】]$/.test(source.plain)) return undefined;
  const end = target.text.length;
  return [{ start: end, end, text: closing }];
}

const mostPairsToCompare = 50;

export function checkBrackets({ source, target, lang, syntax }: TextPair): Finding[] {
  const wanted = findBrackets(source.plain, syntax);
  const given = findBrackets(target.plain, syntax);
  const expectedLone = new Map<string, number>();
  for (const { sign } of wanted.lone) expectedLone.set(sign, (expectedLone.get(sign) ?? 0) + 1);
  const unexpected = given.lone.filter(({ sign }) => {
    const expected = expectedLone.get(sign) ?? 0;
    expectedLone.set(sign, expected - 1);
    return expected <= 0;
  });
  if (unexpected.length > 0) {
    return unexpected.map(({ sign, isOpening }) => ({
      check: "brackets",
      detail: `lone ${sign}`,
      problem: `"${sign}" ${isOpening ? "is not closed" : "is not opened"}`,
      edits:
        unexpected.length === 1 && isOpening && sign !== "{"
          ? closeAtEnd(source, target, sign)
          : undefined,
    }));
  }
  if (wanted.lone.length > 0) return [];

  const loweredSource = source.text.toLowerCase();
  return shapes.flatMap(({ shape }): Finding[] => {
    if (shape === "{ }") return [];
    const all = given.pairs.filter((pair) => pair.shape === shape);
    const needed = wanted.pairs.filter(
      (pair) => pair.shape === shape && !isWordEnding(source.plain, pair),
    );
    if (all.length < needed.length) {
      const usesQuotes =
        shape === "[ ]" && writesWithoutSpaces(lang) && /[「『《]/.test(target.plain);
      if (usesQuotes) return [];
      return [
        {
          check: "brackets",
          detail: `missing ${shape}`,
          problem: `The brackets ${shape} of the source are missing`,
        },
      ];
    }
    if (all.length > mostPairsToCompare) return [];
    const own = all.filter(
      (pair) =>
        !isWordEnding(target.plain, pair) && !repeatsSource(target.plain, pair, loweredSource),
    );
    return own.length <= needed.length
      ? []
      : [
          {
            check: "brackets",
            detail: `extra ${shape}`,
            problem: `The brackets ${shape} are not in the source`,
          },
        ];
  });
}
