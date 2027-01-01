import type { Finding } from "./finding";
import { usesTypographicSpaces } from "./language-rules";
import type { TextPair } from "./visible-text";

const doubledSpace = /(?<=\S)[^\S\r\n]{2,}(?=\S)/g;
const nonBreakingSpace = /[\u00A0\u202F]/;
const looseNonBreakingSpace = /(?<=\p{L}{4})[\u00A0\u202F](?=\p{L}{4})/gu;
const keptTogether =
  /(?<!\p{Nd})(?:\p{Nd}{1,12}|\{[^{}\s]{1,60}\}|%[\w$]{1,8})[\u00A0\u202F](?=\S)/gu;
const mostUnitsToCompare = 20;

const mayHaveDoubledSpace = (plain: string) => /[^\S\r\n]{2}/.test(plain);

function checkDoubledSpaces({ source, target }: TextPair): Finding[] {
  if (!mayHaveDoubledSpace(target.plain) || source.plain.search(doubledSpace) >= 0) return [];
  const edits = [...target.plain.matchAll(doubledSpace)].map((match) => ({
    start: match.index,
    end: match.index + match[0].length,
    text: nonBreakingSpace.exec(match[0])?.[0] ?? " ",
  }));
  return edits.length === 0
    ? []
    : [
        {
          check: "spacing",
          detail: "doubled space",
          problem: "There are several spaces in a row",
          edits,
        },
      ];
}

function checkLooseNonBreakingSpaces({ source, target, lang }: TextPair): Finding[] {
  if (
    usesTypographicSpaces(lang) ||
    nonBreakingSpace.test(source.plain) ||
    !nonBreakingSpace.test(target.plain)
  ) {
    return [];
  }
  const edits = [...target.plain.matchAll(looseNonBreakingSpace)].map(({ index }) => ({
    start: index,
    end: index + 1,
    text: " ",
  }));
  return edits.length === 0
    ? []
    : [
        {
          check: "spacing",
          detail: "extra non-breaking space",
          problem: "A non-breaking space between two words keeps them on one line",
          edits,
        },
      ];
}

function checkUnitsKeptTogether({ source, target }: TextPair): Finding[] {
  if (!nonBreakingSpace.test(source.plain) || nonBreakingSpace.test(target.plain)) return [];
  const units = [...source.text.matchAll(keptTogether)].slice(0, mostUnitsToCompare);
  return units.flatMap((match): Finding[] => {
    const space = match[0].slice(-1);
    const unit = match[0].slice(0, -1);
    const start = target.text.indexOf(`${unit} `);
    const end = start + unit.length;
    const isWithinNumber = /\p{Nd}/u.test(target.text[start - 1] ?? "");
    const isFollowed = /\S/.test(target.text[end + 1] ?? " ");
    const isTwice = target.text.indexOf(unit, start + 1) >= 0;
    if (start < 0 || isWithinNumber || !isFollowed || isTwice) return [];
    return [
      {
        check: "spacing",
        detail: `missing non-breaking space after ${unit}`,
        problem: `The space after ${unit} is non-breaking in the source`,
        edits: [{ start: end, end: end + 1, text: space }],
      },
    ];
  });
}

export const checkSpaces = (pair: TextPair): Finding[] => [
  ...checkDoubledSpaces(pair),
  ...checkLooseNonBreakingSpaces(pair),
  ...checkUnitsKeptTogether(pair),
];

const count = (text: string, pattern: RegExp) => text.match(pattern)?.length ?? 0;
const lineBreak = /\r\n?|\n/g;
const breakWithinSentence =
  /(?<=[\p{L}\p{N},][^\S\r\n]?)(?:\r\n?|\n)(?=[^\S\r\n]?[\p{Ll}\p{Lo}])/gu;
const inBreaks = (number: number) =>
  number === 1 ? "1 line break" : `${number === 0 ? "no" : number} line breaks`;

export function checkLineBreaks({ source, target }: TextPair): Finding[] {
  const sourceText = source.plain.trim();
  const targetText = target.plain.trim();
  const wanted = count(sourceText, lineBreak);
  const given = count(targetText, lineBreak);
  const wantedBetweenSentences = wanted - count(sourceText, breakWithinSentence);
  const givenBetweenSentences = given - count(targetText, breakWithinSentence);
  if (wanted === given || wantedBetweenSentences === givenBetweenSentences) return [];
  return [
    {
      check: "line-breaks",
      detail: `${given} instead of ${wanted}`,
      problem: `The text has ${inBreaks(given)}, the source ${inBreaks(wanted)}`,
    },
  ];
}
