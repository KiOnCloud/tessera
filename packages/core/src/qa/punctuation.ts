import type { Edit, Finding } from "./finding";
import {
  baseLanguage,
  endsVerbsWithFullStop,
  isForeignMark,
  omitsSentenceMarks,
  type SentenceMark,
  sentenceMarkOf,
  writesWithoutSpaces,
  writtenMark,
} from "./language-rules";
import { HOLE, TAG, type TextPair } from "./visible-text";

type Ending = { mark: SentenceMark | null; written: string; start: number; end: number };

const longestTail = 200;
const afterMark = new RegExp(
  `(?:[:;]-?[()]|[\\s"'”’»›“‘「」『』《》〈〉*_)\\]）］】〕}\\p{Cf}\\uFE0F${TAG}]|\\p{Extended_Pictographic}|\\p{Emoji_Modifier}|\\p{Regional_Indicator})+$`,
  "u",
);

function findEnding(plain: string, lang: string): Ending {
  const tail = plain.slice(-longestTail);
  const end = plain.length - (afterMark.exec(tail)?.[0].length ?? 0);
  const marks: SentenceMark[] = [];
  let markStart = end;
  while (markStart > 0 && marks.length < longestTail) {
    const mark = sentenceMarkOf(plain[markStart - 1] ?? "", lang);
    if (mark === null) break;
    marks.push(mark);
    markStart--;
  }
  const [last = null] = marks;
  const dots = marks.filter((mark) => mark === ".").length;
  const mark =
    (["?", "!", "…"] as const).find((strong) => marks.includes(strong)) ?? (dots > 1 ? "…" : last);
  const start = mark === null ? end : plain.slice(0, markStart).trimEnd().length;
  return { mark, written: plain.slice(markStart, end), start, end };
}

const abbreviations: ReadonlySet<string> = new Set(
  (
    "etc usw vs inc incl inkl ltd co corp no nr nº min max sec sek approx ca jr sr st std tdn abs bzw ggf evtl zzgl osv " +
    "jan feb mar apr jun jul aug sep sept oct nov dec mon tue wed thu fri sat sun hr hrs yr yrs wk mo qty amt avg tel ext dept est vol fig mr mrs ms dr prof " +
    "itd itp tj tzn godz str os atd apod např hod ecc pag pág núm máx mín др сек мин ч стр руб шт κλπ"
  ).split(" "),
);
const lastWordWithDot = /((?:\p{L}\.\s?){0,3}[\p{L}\p{M}]+)\.$/u;
const longestAbbreviation = 5;
const wordsInLabel = 3;

function endsWithAbbreviation(plain: string, { end }: Ending, mayBeUnknown: boolean): boolean {
  const before = plain.slice(Math.max(0, end - 60), end);
  const word = lastWordWithDot.exec(before)?.[1];
  if (word === undefined) return false;
  if (word.includes(".") || abbreviations.has(word.toLowerCase())) return true;
  return (
    mayBeUnknown &&
    word.length <= longestAbbreviation &&
    before.trim().split(/\s+/).length <= wordsInLabel
  );
}

const isOrdinal = (plain: string, { start }: Ending, source: string) =>
  new RegExp(`[\\p{Nd}${HOLE}]$`, "u").test(plain.slice(Math.max(0, start - 2), start)) &&
  new RegExp(`[\\d${HOLE}](?:st|nd|rd|th)(?![a-z])`).test(source);

const hasEarlierSentence = (plain: string) => /\p{Ll}["”’)]?\.\s+\p{Lu}/u.test(plain);

function isEquivalent(pair: TextPair, from: Ending, to: Ending): boolean {
  const { source, target, lang } = pair;
  const language = baseLanguage(lang);
  if (from.mark === to.mark) return true;
  if (from.mark === "." && to.mark === null) {
    return omitsSentenceMarks(lang) || endsWithAbbreviation(source.plain, from, false);
  }
  if (from.mark === null && to.mark === ".") {
    return (
      omitsSentenceMarks(lang) ||
      endsVerbsWithFullStop(lang) ||
      endsWithAbbreviation(target.plain, to, true) ||
      isOrdinal(target.plain, to, source.plain) ||
      hasEarlierSentence(source.plain) ||
      hasEarlierSentence(target.plain)
    );
  }
  if (from.mark === "?") {
    if (omitsSentenceMarks(lang)) return true;
    if (language === "hy") return target.plain.includes("՞");
    if (language === "ja") return /か。?$/.test(target.plain.slice(0, to.end));
    return false;
  }
  if (from.mark === "!") {
    if (language === "hy") return target.plain.includes("՜");
    return to.mark === "." && writesWithoutSpaces(lang);
  }
  return from.mark === "," && to.mark === "!";
}

const quote = (sign: string) => `"${sign}"`;

const isSameText = ({ source, target }: TextPair) => source.text === target.text;

export function checkEndMark(pair: TextPair): Finding[] {
  const { source, target, lang, sourceLang } = pair;
  const from = findEnding(source.plain, sourceLang);
  const to = findEnding(target.plain, lang);
  if (from.start === 0 || to.start === 0 || (from.mark === null && to.mark === null)) return [];

  if (from.mark === to.mark && from.mark !== null) {
    const before = target.plain[to.end - 2] ?? "";
    if (isSameText(pair) || !isForeignMark(to.written, before, lang)) return [];
    const right = writtenMark(from.mark, lang)?.trim();
    if (right === undefined) return [];
    return [
      {
        check: "punctuation",
        detail: `${to.written} should be ${right}`,
        problem: `The text ends with ${quote(to.written)}, which this language writes ${quote(right)}`,
        edits: [{ start: to.end - to.written.length, end: to.end, text: right }],
      },
    ];
  }
  if (isSameText(pair) || isEquivalent(pair, from, to)) return [];

  const isAboutQuestion = from.mark === "?" || to.mark === "?";
  if (from.mark === null) {
    return [
      {
        check: "punctuation",
        detail: `extra ${to.written}`,
        problem: `${quote(to.written)} at the end is not in the source`,
        edits: isAboutQuestion ? undefined : [{ start: to.start, end: to.end, text: "" }],
      },
    ];
  }

  const right = from.mark === "…" ? from.written : writtenMark(from.mark, lang);
  const endsAlike = source.text.slice(from.end) === target.text.slice(to.end);
  const edits: Edit[] | undefined =
    right === null || isAboutQuestion || !endsAlike
      ? undefined
      : [{ start: to.start, end: to.end, text: right }];
  const shown = right?.trim() ?? from.written;
  return [
    to.mark === null
      ? {
          check: "punctuation",
          detail: `missing ${shown}`,
          problem: `${quote(shown)} is missing at the end`,
          edits,
        }
      : {
          check: "punctuation",
          detail: `${to.written} instead of ${shown}`,
          problem: `The text ends with ${quote(to.written)}, the source with ${quote(from.written)}`,
          edits,
        },
  ];
}

const spanishSentenceEnd = new RegExp(`[\\p{L}\\p{N}${HOLE}"'”»)]([?!])`, "u");
const startOfWord = new RegExp(`[\\p{L}\\p{N}${HOLE}]`, "u");

export function checkOpeningMark(pair: TextPair): Finding[] {
  const { plain } = pair.target;
  if (baseLanguage(pair.lang) !== "es" || isSameText(pair) || /[¿¡]/.test(plain)) return [];
  const match = spanishSentenceEnd.exec(plain);
  if (match === null || !/\p{L}{2}/u.test(plain)) return [];
  const mark = match[1] ?? "?";
  const opening = mark === "?" ? "¿" : "¡";
  const markStart = match.index + match[0].length - 1;
  const sentence = plain.slice(0, markStart);
  const boundary = Math.max(...[..."?!.…:;,\n"].map((sign) => sentence.lastIndexOf(sign)));
  const offset = sentence.slice(boundary + 1).search(startOfWord);
  const start = boundary + 1 + offset;
  const isOnlySentence = !/[?!]/.test(plain.slice(markStart).replace(/^[?!]+/, ""));
  const isClearStart = offset >= 0 && ![",", ";"].includes(plain[boundary] ?? "");
  return [
    {
      check: "punctuation",
      detail: `missing ${opening}`,
      problem: `${quote(mark)} at the end needs ${quote(opening)} at the start in Spanish`,
      edits: isOnlySentence && isClearStart ? [{ start, end: start, text: opening }] : undefined,
    },
  ];
}
