import type { PluralElement } from "@formatjs/icu-messageformat-parser";

export const PLURAL_CATEGORIES = ["zero", "one", "two", "few", "many", "other"] as const;
export type PluralKind = "cardinal" | "ordinal";

export type PluralForms = {
  categories: readonly string[];
  numbersOf: ReadonlyMap<string, readonly number[]>;
  select: (value: number) => string;
};

const highestNumberInEverydayText = 200;
const mostRememberedLanguages = 400;
const remembered = new Map<string, PluralForms | null>();

function readForms(lang: string, kind: PluralKind): PluralForms | null {
  try {
    const tag = lang.replaceAll("_", "-");
    if (Intl.PluralRules.supportedLocalesOf(tag).length === 0) return null;
    const rules = new Intl.PluralRules(tag, { type: kind });
    const numbersOf = new Map<string, number[]>();
    for (let value = 0; value <= highestNumberInEverydayText; value++) {
      const category = rules.select(value);
      const numbers = numbersOf.get(category);
      if (numbers === undefined) numbersOf.set(category, [value]);
      else numbers.push(value);
    }
    const known = new Set<string>(rules.resolvedOptions().pluralCategories);
    return {
      categories: PLURAL_CATEGORIES.filter((category) => known.has(category)),
      numbersOf,
      select: (value) => rules.select(value),
    };
  } catch {
    return null;
  }
}

export function pluralFormsOf(lang: string, kind: PluralKind): PluralForms | null {
  const name = `${kind} ${lang}`;
  const known = remembered.get(name);
  if (known !== undefined) return known;
  const forms = readForms(lang, kind);
  if (remembered.size >= mostRememberedLanguages) remembered.clear();
  remembered.set(name, forms);
  return forms;
}

export function describeNumbers(numbers: readonly number[]): string {
  return numbers.length <= 3 ? numbers.join(", ") : `${numbers.slice(0, 3).join(", ")} and more`;
}

export const pluralKindOf = (element: PluralElement): PluralKind =>
  element.pluralType ?? "cardinal";
