import { type MessageFormatElement, readElements, TYPE } from "@tessera/core/qa/icu";
import en from "./en.json";
import vi from "./vi.json";

export const LOCALES = ["en", "vi"] as const;
export type Locale = (typeof LOCALES)[number];
export const LOCALE_NAMES: Record<Locale, string> = { en: "English", vi: "Tiếng Việt" };

export type TextKey = keyof typeof en;
export type Message = { key: TextKey; values?: TextValues };
export type Untranslated = { untranslated: string };
export type TextValue = string | number | Message | Untranslated;
export type TextValues = Readonly<Record<string, TextValue>>;
export type Translate = (key: TextKey, values?: TextValues) => string;
export type TextPiece = { tag: string | null; text: string };

const CATALOGUES: Record<Locale, Record<TextKey, string>> = { en, vi };

export function isLocale(value: unknown): value is Locale {
  return LOCALES.some((locale) => locale === value);
}

export const isTextKey = (value: string): value is TextKey => Object.hasOwn(en, value);

export const untranslated = (text: string): Untranslated => ({ untranslated: text });

const parsed = new Map<string, MessageFormatElement[]>();

function elementsOf(message: string): MessageFormatElement[] {
  const known = parsed.get(message);
  if (known !== undefined) return known;
  const elements = readElements(message);
  if (elements === null) throw new Error(`This message cannot be read: ${message}`);
  parsed.set(message, elements);
  return elements;
}

function missing(name: string, problem: string): string {
  const error = new Error(`The value {${name}} ${problem}.`);
  if (!import.meta.env.PROD) throw error;
  console.error(error.message);
  return `{${name}}`;
}

type Numbers = { format: Intl.NumberFormat; plural: Intl.PluralRules };

const numbersFor = (locale: Locale): Numbers => ({
  format: new Intl.NumberFormat(locale),
  plural: new Intl.PluralRules(locale),
});

const NUMBERS: Record<Locale, Numbers> = { en: numbersFor("en"), vi: numbersFor("vi") };

function write(
  locale: Locale,
  elements: readonly MessageFormatElement[],
  values: TextValues,
  counted: number | null,
): string {
  const numbers = NUMBERS[locale];
  const writeOne = (element: MessageFormatElement): string => {
    if (element.type === TYPE.literal) return element.value;
    if (element.type === TYPE.pound) return counted === null ? "#" : numbers.format.format(counted);
    const name = element.value;
    const value = values[name];
    if (value === undefined) return missing(name, "was not given");
    if (element.type === TYPE.argument) return showValue(locale, value);
    if (typeof value !== "number") return missing(name, "must be a number");
    if (element.type === TYPE.number) return numbers.format.format(value);
    if (element.type !== TYPE.plural) return missing(name, "has a format that is not supported");
    const branch =
      element.options[`=${value}`] ??
      element.options[numbers.plural.select(value)] ??
      element.options.other;
    return branch === undefined
      ? missing(name, "has no matching plural branch")
      : write(locale, branch.value, values, value);
  };
  return elements.map(writeOne).join("");
}

function showValue(locale: Locale, value: TextValue): string {
  if (typeof value === "string") return value;
  if (typeof value === "number") return String(value);
  return show(locale, value);
}

export function show(locale: Locale, message: Message | Untranslated): string {
  return "untranslated" in message
    ? message.untranslated
    : TRANSLATE[locale](message.key, message.values);
}

const translateIn =
  (locale: Locale): Translate =>
  (key, values = {}) =>
    write(locale, elementsOf(CATALOGUES[locale][key]), values, null);

const TRANSLATE: Record<Locale, Translate> = { en: translateIn("en"), vi: translateIn("vi") };

export const textIn = (locale: Locale): Translate => TRANSLATE[locale];

const TAGGED = /<([a-z]+)>([^<]*)<\/\1>/g;

export function piecesIn(locale: Locale, key: TextKey, values: TextValues = {}): TextPiece[] {
  const message = CATALOGUES[locale][key];
  const pieces: TextPiece[] = [];
  const add = (tag: string | null, part: string) => {
    if (tag === null && part === "") return;
    pieces.push({ tag, text: write(locale, elementsOf(part), values, null) });
  };
  let at = 0;
  for (const match of message.matchAll(TAGGED)) {
    add(null, message.slice(at, match.index));
    add(match[1] ?? null, match[2] ?? "");
    at = match.index + match[0].length;
  }
  add(null, message.slice(at));
  return pieces;
}
