import {
  type MessageFormatElement,
  type PluralElement,
  TYPE,
} from "@formatjs/icu-messageformat-parser";
import type { Edit, Finding } from "./finding";
import type { PlaceholderSyntax } from "./placeholders";
import { describeNumbers, PLURAL_CATEGORIES, pluralFormsOf, pluralKindOf } from "./plural-rules";

const categories: ReadonlySet<string> = new Set(PLURAL_CATEGORIES);
const exactNumber = /^=\d+$/;
const numbersNamedInFlutter: ReadonlySet<string> = new Set(["zero", "one", "two"]);

function findPlurals(elements: readonly MessageFormatElement[]): PluralElement[] {
  return elements.flatMap((element): PluralElement[] => {
    if (element.type !== TYPE.plural && element.type !== TYPE.select) return [];
    const nested = Object.values(element.options).flatMap((option) => findPlurals(option.value));
    return element.type === TYPE.plural ? [element, ...nested] : nested;
  });
}

function renameBranch(
  text: string,
  plural: PluralElement,
  name: string,
  meant: string,
): Edit[] | undefined {
  const brace = plural.options[name]?.location?.start.offset;
  if (brace === undefined) return undefined;
  const start = text.lastIndexOf(name, brace - 1);
  return start < 0 ? undefined : [{ start, end: start + name.length, text: meant }];
}

export function checkPluralForms(
  target: string,
  targetElements: readonly MessageFormatElement[],
  sourceElements: readonly MessageFormatElement[],
  lang: string,
  syntax: PlaceholderSyntax,
): Finding[] {
  const namesInSource = new Set(
    findPlurals(sourceElements).flatMap((plural) => Object.keys(plural.options)),
  );
  return findPlurals(targetElements).flatMap((plural) => {
    const forms = pluralFormsOf(lang, pluralKindOf(plural));
    const names = Object.keys(plural.options).filter((name) => !exactNumber.test(name));
    const isPossible = (name: string) =>
      namesInSource.has(name) ||
      (categories.has(name) && (forms === null || forms.categories.includes(name))) ||
      (syntax === "icu" && numbersNamedInFlutter.has(name));
    const isCovered = (category: string, numbers: readonly number[]) =>
      names.includes(category) ||
      numbers.every((value) => Object.hasOwn(plural.options, `=${value + (plural.offset ?? 0)}`));

    const impossible = names.filter((name) => !isPossible(name));
    const missing = (forms?.categories ?? []).flatMap((category) => {
      const numbers = forms?.numbersOf.get(category);
      return numbers === undefined || isCovered(category, numbers) ? [] : [{ category, numbers }];
    });
    const onlyMissing = missing.length === 1 ? missing[0]?.category : undefined;
    const known = (forms?.categories ?? PLURAL_CATEGORIES).join(", ");
    return [
      ...impossible.map(
        (name): Finding => ({
          check: "plural-forms",
          detail: name,
          problem: `The plural branch "${name}" is never used. This language has: ${known}`,
          edits:
            onlyMissing !== undefined && impossible.length === 1 && !categories.has(name)
              ? renameBranch(target, plural, name, onlyMissing)
              : undefined,
        }),
      ),
      ...missing.map(
        ({ category, numbers }): Finding => ({
          check: "missing-plural-forms",
          detail: category,
          problem: `The plural branch "${category}" is missing, for ${describeNumbers(numbers)}`,
        }),
      ),
    ];
  });
}
