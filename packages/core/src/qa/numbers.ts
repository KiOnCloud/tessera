import type { Finding } from "./finding";
import { baseLanguage } from "./language-rules";
import { isForOneNumber, type TextPair, type VisibleText } from "./visible-text";

type WrittenNumber = { text: string; value: string; start: number; end: number };

const numberPattern =
  /\p{Nd}+(?:[.,٫٬'’](?=\p{Nd})\p{Nd}+|[ \u00A0\u202F\u2009](?=\p{Nd}{3}(?!\p{Nd}))\p{Nd}{3})*/gu;
const zeros =
  "0\u0660\u06F0\u07C0\u0966\u09E6\u0A66\u0AE6\u0B66\u0BE6\u0C66\u0CE6\u0D66\u0E50\u0ED0\u0F20\u1040\u17E0\u1810\uFF10";
const valueOfDigit = new Map(
  [...zeros].flatMap((zero) =>
    Array.from({ length: 10 }, (_, value): [string, string] => [
      String.fromCodePoint((zero.codePointAt(0) ?? 0) + value),
      String(value),
    ]),
  ),
);

const inAsciiDigits = (written: string) =>
  written.replace(/\p{Nd}/gu, (digit) => valueOfDigit.get(digit) ?? digit);

function withoutTrailingZeros(digits: string): string {
  let end = digits.length;
  while (end > 0 && digits[end - 1] === "0") end--;
  return digits.slice(0, end);
}

const withoutLeadingZeros = (digits: string) => digits.replace(/^0+(?=\d)/, "");

function readValue(written: string): string {
  const digits = inAsciiDigits(written);
  const groups = digits.split(/\D/);
  const [first = "", ...rest] = groups;
  const last = rest.at(-1);
  if (last === undefined) return withoutLeadingZeros(first);

  const isGrouped =
    last.length === 3 &&
    !/^0*$/.test(first) &&
    rest.every((group) => group.length === 2 || group.length === 3);
  if (isGrouped) return withoutLeadingZeros(groups.join(""));

  const separator = digits.at(-last.length - 1) ?? "";
  if (digits.split(separator).length !== 2) return groups.map(withoutLeadingZeros).join(".");
  const whole = withoutLeadingZeros(groups.slice(0, -1).join(""));
  const decimals = withoutTrailingZeros(last);
  return decimals === "" ? whole : `${whole}.${decimals}`;
}

const findNumbers = (plain: string): WrittenNumber[] =>
  /\p{Nd}/u.test(plain)
    ? [...plain.matchAll(numberPattern)].map((match) => ({
        text: match[0],
        value: readValue(match[0]),
        start: match.index,
        end: match.index + match[0].length,
      }))
    : [];

const partsOf = (written: string) =>
  inAsciiDigits(written)
    .split(/\D/)
    .map((part) => withoutLeadingZeros(part));

const magnitudes: readonly [pattern: RegExp, factor: number][] = [
  [/^\s?[百]/u, 100],
  [/^\s?[千천]/u, 1e3],
  [
    /^\s?(?:k|thousand|mille|mil|mila|tausend|duizend|tusen|tusind|tys|tisíc|ezer|bin|nghìn|ngàn|ribu|тыс\p{L}*|тис\p{L}*|พัน|ألف|آلاف)(?![\p{L}\p{M}])/iu,
    1e3,
  ],
  [/^\s?(?:[万萬만]|หมื่น)/u, 1e4],
  [/^\s?(?:lakhs?|लाख|লাখ|لاکھ|แสน)/iu, 1e5],
  [
    /^\s?(?:m|mn|mio|millions?|millionen|millioner|millones|millón|milhão|milhões|milione|milioni|milion\p{L}{0,3}|miljoen|miljoner|milyon|triệu|juta|млн|миллион\p{L}*|мільйон\p{L}*|ล้าน|مليون|ملايين)(?![\p{L}\p{M}])/iu,
    1e6,
  ],
  [/^\s?(?:crores?|करोड़|কোটি|کروڑ)/iu, 1e7],
  [/^\s?[億亿억]/u, 1e8],
  [
    /^\s?(?:bn|billion|mrd|milliards?|milliarden|milliarder|miliard\p{L}{0,3}|miljard|miljarder|milyar|miliar|tỷ|tỉ|млрд|миллиард\p{L}*|мільярд\p{L}*|مليار)(?![\p{L}\p{M}])/iu,
    1e9,
  ],
];

function findAmounts(numbers: readonly WrittenNumber[], plain: string): number[] {
  let sum = 0;
  let sumEnds = -1;
  return numbers.map(({ value, start, end }) => {
    const after = plain.slice(end, end + 14);
    let amount = Number(value);
    let amountEnds = end;
    for (const [pattern, factor] of magnitudes) {
      const unit = pattern.exec(after);
      if (unit === null) continue;
      amount *= factor;
      amountEnds = end + unit[0].length;
      break;
    }
    sum = start === sumEnds ? sum + amount : amount;
    sumEnds = amountEnds > end ? amountEnds : -1;
    return sum;
  });
}

const smallestAmountWrittenWithWord = 1000;

const hanNumerals = ["〇零", "一", "二两兩", "三", "四", "五", "六", "七", "八", "九", "十"];
const usesHanNumerals = new Set(["zh", "yue", "wuu", "ja"]);

const wordForOne: Readonly<Record<string, RegExp>> = Object.fromEntries(
  Object.entries({
    cs: "jed\\p{L}+",
    da: "en|et|én|ét",
    de: "ein\\p{L}{0,2}",
    en: "one|an?|single",
    es: "un|una|uno",
    fr: "un|une",
    it: "un|uno|una",
    nb: "en|ei|et|én|ett",
    nl: "een|één",
    no: "en|ei|et|én|ett",
    pl: "jed\\p{L}+",
    pt: "um|uma",
    ro: "un|o|una|unu",
    ru: "од\\p{L}+",
    sv: "en|ett",
    uk: "од\\p{L}+",
    vi: "một",
  }).map(([language, words]) => [
    language,
    new RegExp(`(?<![\\p{L}\\p{M}])(?:${words})(?![\\p{L}\\p{M}])`, "iu"),
  ]),
);

function isSmallNumberInWords(value: string, plain: string, lang: string): boolean {
  const language = baseLanguage(lang);
  const number = Number(value);
  if (usesHanNumerals.has(language) && number <= 10) {
    return [...(hanNumerals[number] ?? "")].some((numeral) => plain.includes(numeral));
  }
  if (number === 2) return language === "ar";
  if (number !== 1) return false;
  return Object.hasOwn(wordForOne, language) ? (wordForOne[language]?.test(plain) ?? true) : true;
}

const isZeroInWords = (value: string, after: string) => value === "0" && !/^\s?[%٪％]/u.test(after);

function isWrittenInAnotherWay(
  number: WrittenNumber,
  source: string,
  values: Set<string>,
): boolean {
  const { value, start, end } = number;
  const before = source.slice(Math.max(0, start - 3), start);
  const after = source.slice(end, end + 12);
  if (/[a-z]$/i.test(before) && /^[a-z]/i.test(after)) return true;
  if (/^(?:st|nd|rd|th)(?![a-z])/i.test(after)) return true;
  if ((value === "24" && /^\/7(?!\d)/.test(after)) || (value === "7" && before === "24/")) {
    return true;
  }
  const halfOfDay = /^(?::\d{2})?\s?([ap])\.?\s?m(?![a-z])/i.exec(after)?.[1]?.toLowerCase();
  if (halfOfDay === undefined) return false;
  return values.has(String((Number(value) % 12) + (halfOfDay === "p" ? 12 : 0)));
}

const printsBranchNumber = ({ tokens, branch }: VisibleText) =>
  branch !== null && tokens.some(({ name }) => name === `{${branch.argument}}`);

export function checkNumbers(pair: TextPair): Finding[] {
  const { source, target, branchNumber, lang } = pair;
  const wanted = findNumbers(source.plain);
  if (wanted.length === 0) return [];
  const given = findNumbers(target.plain);
  const values = new Set(given.flatMap(({ text, value }) => [value, ...partsOf(text)]));
  const givenAmounts = new Set(findAmounts(given, target.plain));
  const wantedAmounts = findAmounts(wanted, source.plain);

  return wanted.flatMap((number, index): Finding[] => {
    const { text, value, end } = number;
    const amount = wantedAmounts[index] ?? 0;
    const isBranchNumber = target.branch?.isPlural === true && value === String(branchNumber);
    const isPresent =
      values.has(value) ||
      partsOf(text).every((part) => values.has(part)) ||
      (amount >= smallestAmountWrittenWithWord && givenAmounts.has(amount)) ||
      (isBranchNumber && (isForOneNumber(target) || printsBranchNumber(target))) ||
      isZeroInWords(value, source.plain.slice(end, end + 2)) ||
      isSmallNumberInWords(value, target.plain, lang) ||
      isWrittenInAnotherWay(number, source.plain, values);
    return isPresent
      ? []
      : [
          {
            check: "numbers",
            detail: `missing ${inAsciiDigits(text)}`,
            problem: `The number ${text} is missing`,
          },
        ];
  });
}
