import { reasonOf, Unholdable } from "./file-format";
import {
  CATEGORIES,
  categoryOf,
  DEFAULT_VARIABLE,
  isBranching,
  type Part,
  readPlural,
  writePart,
  writePlural,
} from "./plurals";
import { COMPARED_NUMBERS, type PluralRule } from "./po-plural-rules";
import { type CompareForms, readPrintfForms, writePrintfForms } from "./printf-plurals";

const PLAIN_NUMBER = "%d";
const MAX_NUMBERS_APART = 2;

type Forms = ReadonlyMap<string, readonly Part[]>;

const exactName = (number: number) => `=${number}`;

const written = (parts: readonly Part[]) => parts.map(writePart).join("");

function formNameFor(number: number, forms: ReadonlyMap<string, unknown>, lang: string): string {
  const names = [exactName(number), categoryOf(number, lang)];
  return names.find((name) => forms.has(name)) ?? "other";
}

const numbersIn = (forms: Forms) => [
  ...COMPARED_NUMBERS,
  ...[...forms.keys()].filter((name) => name.startsWith("=")).map((name) => Number(name.slice(1))),
];

function numbersByIndex(rule: PluralRule, lang: string): Map<string, Map<number, number[]>> {
  const numbers = new Map<string, Map<number, number[]>>();
  for (const number of COMPARED_NUMBERS) {
    const category = categoryOf(number, lang);
    const byIndex = numbers.get(category) ?? new Map<number, number[]>();
    const index = rule.indexOf(number);
    const together = byIndex.get(index) ?? [];
    together.push(number);
    byIndex.set(index, together);
    numbers.set(category, byIndex);
  }
  return numbers;
}

export function messageFromPo(
  texts: ReadonlyMap<number, string>,
  rule: PluralRule,
  lang: string,
): string {
  for (let index = 0; index < rule.count; index++) {
    if ((texts.get(index) ?? "") === "") throw new Unholdable(`has no text in msgstr[${index}]`);
  }
  const parts = readPrintfForms(texts);
  const partsAt = (index: number) => parts.get(index) ?? [];
  const numbers = numbersByIndex(rule, lang);
  const forms = new Map<string, readonly Part[]>();
  for (const category of CATEGORIES) {
    const ranked = [...(numbers.get(category) ?? [])].sort(([, a], [, b]) => b.length - a.length);
    const [main, ...others] = ranked;
    if (main === undefined) continue;
    const usual = partsAt(main[0]);
    forms.set(category, usual);
    for (const [index, apart] of others) {
      if (written(partsAt(index)) === written(usual)) continue;
      if (apart.length > MAX_NUMBERS_APART) {
        throw new Unholdable(`has plural forms that do not fit the plurals of "${lang}"`);
      }
      for (const number of apart) forms.set(exactName(number), partsAt(index));
    }
  }
  if (!forms.has("other")) forms.set("other", partsAt(rule.count - 1));
  return writePlural({ variable: DEFAULT_VARIABLE, ordinal: false, forms });
}

function formsOf(text: string): Forms {
  const plural = readPlural(text);
  if (plural === null) return readPrintfForms(new Map([["other", text]]));
  if (plural.ordinal) {
    throw new Unholdable("counts a position such as 1st, which the format has no form for");
  }
  return plural.forms;
}

export type PoTexts = { texts: Map<number, string>; alteration: string | undefined };

export function poFromMessage(
  text: string,
  rule: PluralRule,
  lang: string,
  numberToken: string,
): PoTexts {
  const forms = formsOf(text);
  const partsOf = (name: string) => forms.get(name) ?? [];
  const nameByIndex = new Map<number, string>();
  for (const number of numbersIn(forms)) {
    const index = rule.indexOf(number);
    if (!Number.isInteger(index) || index < 0 || index >= rule.count) {
      throw new Unholdable(
        `has a form for ${number}, which the Plural-Forms of the file leave out`,
      );
    }
    const name = formNameFor(number, forms, lang);
    const known = nameByIndex.get(index) ?? name;
    if (known !== name && written(partsOf(known)) !== written(partsOf(name))) {
      throw new Unholdable("has more plural forms than the Plural-Forms of the file tell apart");
    }
    nameByIndex.set(index, name);
  }
  const byIndex = new Map(
    Array.from({ length: rule.count }, (_, index) => [
      index,
      partsOf(nameByIndex.get(index) ?? "other"),
    ]),
  );
  const used = new Set<string>(COMPARED_NUMBERS.map((number) => categoryOf(number, lang)));
  const readBack = used.has("other") ? partsOf("other") : (byIndex.get(rule.count - 1) ?? []);
  const isLost = [...forms].some(
    ([name, form]) =>
      !name.startsWith("=") && !used.has(name) && written(form) !== written(readBack),
  );
  return {
    texts: writePrintfForms(byIndex, numberToken),
    alteration: isLost
      ? "has a form that only fractions or very large numbers use, which gettext has no place for"
      : undefined,
  };
}

export function pluralIdFor(sourceText: string | undefined): string | undefined {
  if (sourceText === undefined || !isBranching(sourceText)) return undefined;
  try {
    return writePrintfForms(formsOf(sourceText), PLAIN_NUMBER).get("other");
  } catch (error) {
    reasonOf(error);
    return undefined;
  }
}

export function comparedPo(compare: CompareForms, text: string, lang: string): string {
  try {
    const forms = compare(formsOf(text));
    return JSON.stringify(
      COMPARED_NUMBERS.map((number) => forms.get(formNameFor(number, forms, lang))),
    );
  } catch (error) {
    reasonOf(error);
    return JSON.stringify(text);
  }
}
