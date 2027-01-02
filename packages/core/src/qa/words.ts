import type { Finding } from "./finding";
import { findTerm, type GlossaryTerm } from "./glossary";
import { baseLanguage, capitalizesNouns, repeatsByMistake } from "./language-rules";
import { HOLE, LINK, type TextPair } from "./visible-text";

type Word = { text: string; start: number; end: number };

const wordPattern = /[\p{L}\p{M}\p{N}'’-]+/gu;
const firstReadable = new RegExp(`[\\p{L}\\p{N}${HOLE}${LINK}]`, "u");
const casedScript = /^[\p{Script=Latin}\p{Script=Greek}\p{Script=Cyrillic}\p{Script=Armenian}]/u;
const scriptWithoutCase =
  /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\p{Script=Arabic}\p{Script=Hebrew}\p{Script=Thai}\p{Script=Devanagari}\p{Script=Georgian}]/u;
const capitalizedInEnglishOnly =
  /^(?:I(?:['’]\p{L}+)?|(?:Mon|Tues|Wednes|Thurs|Fri|Satur|Sun)days?|Mon|Tue|Wed|Thu|Fri|Sat|Sun|January|February|March|April|May|June|July|August|September|October|November|December|Jan|Feb|Mar|Apr|Jun|Jul|Aug|Sept?|Oct|Nov|Dec|French|Greek|Dutch|Czech|Thai|Arabic|Hebrew|Hindi|Urdu|Welsh|\p{Lu}\p{L}+(?:ish|ese|ian|ean))$/u;

const findWords = (plain: string): Word[] =>
  [...plain.matchAll(wordPattern)].map((match) => ({
    text: match[0],
    start: match.index,
    end: match.index + match[0].length,
  }));

const hasWord = (plain: string, word: string) =>
  plain.includes(word) && findWords(plain).some(({ text }) => text === word);

const isKeptTerm = (word: string, glossary: readonly GlossaryTerm[]) =>
  glossary.some(({ kind, term }) => kind === "keep" && findFirstWord(term)?.text === word);

const isUpper = (text: string) => /^\p{Lu}/u.test(text);
const isLower = (text: string) => /^\p{Ll}/u.test(text);
const hasCapitalInside = (word: string) => /\p{Lu}/u.test(word.slice(1));

function findFirstWord(plain: string): Word | null {
  const start = plain.search(firstReadable);
  if (start < 0 || !/^\p{L}/u.test(plain.slice(start, start + 2))) return null;
  const match = /^[\p{L}\p{M}\p{N}'’-]+/u.exec(plain.slice(start, start + 200));
  if (match === null) return null;
  const text = match[0].replace(/['’-]{1,3}$/, "");
  return { text, start, end: start + text.length };
}

function capitalize(letter: string, lang: string): string {
  const language = baseLanguage(lang);
  return language === "tr" || language === "az"
    ? letter.toLocaleUpperCase(language)
    : letter.toUpperCase();
}

function differsInCapital(own: Word, original: Word, pair: TextPair): "capital" | "small" | null {
  const { target, lang, sourceLang } = pair;
  if (isLower(original.text) && isUpper(own.text)) {
    const isName = hasCapitalInside(original.text) || hasCapitalInside(own.text);
    return isName || capitalizesNouns(lang) ? null : "capital";
  }
  if (!isUpper(original.text) || !isLower(own.text) || hasCapitalInside(own.text)) return null;
  if (capitalizedInEnglishOnly.test(original.text) || capitalizesNouns(sourceLang)) return null;
  const isShortenedWord = own.text.length === 1 && /['’‘]$/.test(target.plain.slice(0, own.start));
  return isShortenedWord ? null : "small";
}

export function checkFirstLetter(pair: TextPair): Finding[] {
  const { source, target, lang, glossary } = pair;
  const own = findFirstWord(target.plain);
  const original = findFirstWord(source.plain);
  if (own === null || original === null) return [];
  if (!casedScript.test(own.text) || !casedScript.test(original.text)) return [];
  const difference = differsInCapital(own, original, pair);
  if (difference === null || scriptWithoutCase.test(target.plain)) return [];
  if (hasWord(source.plain, own.text) || hasWord(target.plain, original.text)) return [];
  if (isKeptTerm(own.text, glossary)) return [];

  if (difference === "capital") {
    return [
      {
        check: "capitalization",
        detail: `capital in ${own.text}`,
        problem: `"${own.text}" starts with a capital letter, the source does not`,
      },
    ];
  }
  const isDutchDigraph = baseLanguage(lang) === "nl" && own.text.startsWith("ij");
  const letter = isDutchDigraph ? "ij" : (own.text.match(/^./u)?.[0] ?? "");
  return [
    {
      check: "capitalization",
      detail: `small letter in ${own.text}`,
      problem: `"${own.text}" starts with a small letter, the source with a capital`,
      edits: [{ start: own.start, end: own.start + letter.length, text: capitalize(letter, lang) }],
    },
  ];
}

const shortestShoutedWord = 4;
const shoutedWords = (plain: string) =>
  findWords(plain).filter(
    ({ text }) =>
      /^[\p{Lu}\p{M}'’-]+$/u.test(text) &&
      text.replace(/[^\p{Lu}]/gu, "").length >= shortestShoutedWord,
  );
const hasSmallLetter = (plain: string) => /\p{Ll}/u.test(plain);
const wordsInShoutedSource = 2;

export function checkAllCapitals({ source, target }: TextPair): Finding[] {
  if (hasSmallLetter(source.plain) && !hasSmallLetter(target.plain)) {
    const isShouted = shoutedWords(target.plain).some(({ text }) => !source.plain.includes(text));
    return isShouted
      ? [
          {
            check: "all-caps",
            detail: "only capitals",
            problem: "The text is in capital letters, the source is not",
          },
        ]
      : [];
  }
  const isSourceShouted =
    !hasSmallLetter(source.plain) && shoutedWords(source.plain).length >= wordsInShoutedSource;
  return isSourceShouted && hasSmallLetter(target.plain)
    ? [
        {
          check: "all-caps",
          detail: "no capitals",
          problem: "The source is in capital letters, the text is not",
        },
      ]
    : [];
}

function findRepeats(plain: string, mayDifferInCase: boolean): (Word & { first: Word })[] {
  const words = findWords(plain);
  return words.flatMap((word, index) => {
    const first = words[index - 1];
    if (first === undefined || word.text.length < 2 || !/\p{L}/u.test(word.text)) return [];
    if (word.text.length !== first.text.length) return [];
    if (!/^\s+$/.test(plain.slice(first.end, word.start))) return [];
    const isSame =
      word.text === first.text ||
      (mayDifferInCase && index === 1 && word.text.toLowerCase() === first.text.toLowerCase());
    return isSame ? [{ ...word, first }] : [];
  });
}

export function checkRepeatedWords({ source, target, lang }: TextPair): Finding[] {
  const repeats = findRepeats(target.plain, !capitalizesNouns(lang)).filter(({ text }) =>
    repeatsByMistake(text, lang),
  );
  if (repeats.length === 0 || findRepeats(source.plain, true).length > 0) return [];
  return repeats.map(({ text, first, end }) => ({
    check: "repeated-word",
    detail: text.toLowerCase(),
    problem: `"${text}" stands twice in a row`,
    edits: [{ start: first.end, end, text: "" }],
  }));
}

const translatableWord = /^\p{Lu}?(?:\p{Ll}|\p{Lo})[\p{Ll}\p{Lo}\p{M}'’-]*$/u;
const isTranslatable = (word: string) => [...word].length > 1 && translatableWord.test(word);

function withoutKeptTerms(plain: string, glossary: readonly GlossaryTerm[]): string {
  let text = plain;
  for (const { kind, term, caseSensitive } of glossary) {
    if (kind !== "keep") continue;
    for (const { start, end } of findTerm(text, term, caseSensitive)) {
      text = text.slice(0, start) + HOLE.repeat(end - start) + text.slice(end);
    }
  }
  return text;
}

export function checkUntranslated(
  sourceText: string,
  targetText: string,
  pairs: readonly TextPair[],
): Finding[] {
  const [first] = pairs;
  const text = targetText.trim();
  if (first === undefined || text !== sourceText.trim()) return [];
  if (baseLanguage(first.lang) === baseLanguage(first.sourceLang)) return [];
  const hasWords = pairs.some(({ target }) =>
    findWords(withoutKeptTerms(target.plain, first.glossary)).some((word) =>
      isTranslatable(word.text),
    ),
  );
  return hasWords
    ? [{ check: "untranslated", detail: text, problem: "The text is the same as the source" }]
    : [];
}

const timesAsLong = 5;
const spareCharacters = 40;

export function checkMuchLonger({ source, target }: TextPair): Finding[] {
  return target.text.length <= source.text.length * timesAsLong + spareCharacters
    ? []
    : [
        {
          check: "much-longer",
          detail: "much longer",
          problem: `The text is more than ${timesAsLong} times as long as the source`,
        },
      ];
}
