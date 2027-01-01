import {
  type MessageFormatElement,
  type PluralElement,
  parse,
  TYPE,
} from "@formatjs/icu-messageformat-parser";
import { Unholdable } from "./file-format";

export const CATEGORIES = ["zero", "one", "two", "few", "many", "other"] as const;
export type Category = (typeof CATEGORIES)[number];

export type Part =
  { kind: "text"; value: string } | { kind: "count" } | { kind: "argument"; source: string };

export type Plural = {
  variable: string;
  ordinal: boolean;
  forms: ReadonlyMap<string, readonly Part[]>;
};

export type FileForms = ReadonlyMap<Category, readonly Part[]>;

export const DEFAULT_VARIABLE = "count";

const BRANCHING = /\{\s*[\p{L}\p{N}_]+\s*,\s*(?:plural|select|selectordinal)\s*,/u;
const HIGHEST_SAMPLE = 200;

export const isBranching = (text: string) => BRANCHING.test(text);

export const isCategory = (name: string): name is Category =>
  CATEGORIES.some((category) => category === name);

const CATEGORY_ORDER: readonly string[] = CATEGORIES;

export const byCategory = (a: string, b: string) =>
  CATEGORY_ORDER.indexOf(a) - CATEGORY_ORDER.indexOf(b);

export function parseMessage(text: string): MessageFormatElement[] {
  try {
    return parse(text, { ignoreTag: true, captureLocation: true });
  } catch {
    throw new Unholdable("has plural or select syntax that cannot be read");
  }
}

export function joinText(parts: readonly Part[]): Part[] {
  const joined: Part[] = [];
  for (const part of parts) {
    const last = joined.at(-1);
    if (part.kind === "text" && last?.kind === "text") {
      joined[joined.length - 1] = { kind: "text", value: last.value + part.value };
    } else if (part.kind !== "text" || part.value !== "") {
      joined.push(part);
    }
  }
  return joined;
}

function partsOf(
  message: string,
  elements: readonly MessageFormatElement[],
  variable: string,
): Part[] {
  return elements.map((element): Part => {
    if (element.type === TYPE.literal) return { kind: "text", value: element.value };
    if (element.type === TYPE.pound) return { kind: "count" };
    if (element.type === TYPE.argument && element.value === variable) return { kind: "count" };
    if (element.type === TYPE.plural) {
      throw new Unholdable("has more than one plural, and the format has room for one");
    }
    if (element.type === TYPE.select) {
      throw new Unholdable("has a select, which the format has no form for");
    }
    const start = element.location?.start.offset ?? 0;
    const end = element.location?.end.offset ?? 0;
    return { kind: "argument", source: message.slice(start + 1, end - 1).trim() };
  });
}

const isPlural = (element: MessageFormatElement): element is PluralElement =>
  element.type === TYPE.plural;

export function readPlural(message: string): Plural | null {
  if (!isBranching(message)) return null;
  const elements = parseMessage(message);
  const at = elements.findIndex(isPlural);
  const plural = elements[at];
  if (plural === undefined || !isPlural(plural)) {
    throw new Unholdable("has a select, which the format has no form for");
  }
  if (plural.offset !== 0) {
    throw new Unholdable("has a plural with an offset, which the format has no place for");
  }
  const before = partsOf(message, elements.slice(0, at), plural.value);
  const after = partsOf(message, elements.slice(at + 1), plural.value);
  const forms = new Map(
    Object.entries(plural.options).map(([name, option]) => [
      name,
      joinText([...before, ...partsOf(message, option.value, plural.value), ...after]),
    ]),
  );
  return { variable: plural.value, ordinal: plural.pluralType === "ordinal", forms };
}

const quoted = (run: string) => `'${run.replaceAll("'", "''")}'`;

export function escapeMessageText(value: string, isInPlural: boolean): string {
  const special = isInPlural ? /('+)(?=([\s\S]?))|[{}#][{}#']*/g : /('+)(?=([\s\S]?))|[{}][{}']*/g;
  const opensQuote = isInPlural ? "{}#<>" : "{}<>";
  return value.replace(
    special,
    (found, apostrophes: string | undefined, next: string | undefined) => {
      if (apostrophes === undefined) return quoted(found);
      const isPlain = next !== undefined && next !== "" && !opensQuote.includes(next);
      return "''".repeat(apostrophes.length - 1) + (isPlain ? "'" : "''");
    },
  );
}

export function writePart(part: Part): string {
  if (part.kind === "count") return "#";
  return part.kind === "text" ? escapeMessageText(part.value, true) : `{${part.source}}`;
}

const isExact = (name: string) => name.startsWith("=");

export function writePlural({ variable, ordinal, forms }: Plural): string {
  const bodies = [...forms].map(([name, parts]) => [name, parts.map(writePart).join("")] as const);
  return joinBranches(variable, ordinal, new Map(bodies));
}

export function joinBranches(
  variable: string,
  ordinal: boolean,
  bodies: ReadonlyMap<string, string>,
): string {
  const names = [...bodies.keys()];
  const ordered = [...names.filter(isExact), ...names.filter(isCategory).sort(byCategory)];
  const branches = ordered.map((name) => `${name} {${bodies.get(name) ?? ""}}`);
  return `{${variable}, ${ordinal ? "selectordinal" : "plural"}, ${branches.join(" ")}}`;
}

const rulesByLanguage = new Map<string, Intl.PluralRules>();

function rulesOf(lang: string, ordinal: boolean): Intl.PluralRules {
  const key = `${lang} ${ordinal}`;
  const known = rulesByLanguage.get(key);
  if (known !== undefined) return known;
  const type = ordinal ? "ordinal" : "cardinal";
  let rules: Intl.PluralRules;
  try {
    rules = new Intl.PluralRules(lang.replaceAll("_", "-"), { type });
  } catch {
    rules = new Intl.PluralRules("en", { type });
  }
  rulesByLanguage.set(key, rules);
  return rules;
}

export function categoryOf(number: number, lang: string): Category {
  return rulesOf(lang, false).select(number) as Category;
}

export function categoriesOf(lang: string, ordinal = false): Category[] {
  const found = rulesOf(lang, ordinal).resolvedOptions().pluralCategories as Category[];
  return [...found].sort(byCategory);
}

function isOnlyFor(category: Category, number: number, lang: string): boolean {
  for (let sample = 0; sample <= HIGHEST_SAMPLE; sample++) {
    if ((categoryOf(sample, lang) === category) !== (sample === number)) return false;
  }
  return true;
}

export type PluralStyle = {
  zeroMeansExactlyZero: boolean;
  needsEveryCategory: boolean;
  takesOrdinals: boolean;
};

export function toFileForms<Value = readonly Part[]>(
  plural: { ordinal: boolean; forms: ReadonlyMap<string, Value> },
  lang: string,
  style: PluralStyle,
): Map<Category, Value> {
  if (plural.ordinal && !style.takesOrdinals) {
    throw new Unholdable("counts a position such as 1st, which the format has no form for");
  }
  const forms = new Map<Category, Value>();
  const hasZero = categoriesOf(lang).includes("zero");
  for (const [name, parts] of plural.forms) {
    if (!isCategory(name)) continue;
    const isNeverUsed =
      name === "zero" && !hasZero && style.zeroMeansExactlyZero && !plural.ordinal;
    if (!isNeverUsed) forms.set(name, parts);
  }
  for (const [name, parts] of plural.forms) {
    if (!isExact(name)) continue;
    if (!plural.ordinal && name === "=1" && isOnlyFor("one", 1, lang)) {
      forms.set("one", parts);
    } else if (
      !plural.ordinal &&
      name === "=0" &&
      (isOnlyFor("zero", 0, lang) || (style.zeroMeansExactlyZero && !hasZero))
    ) {
      forms.set("zero", parts);
    } else {
      throw new Unholdable(
        `has a form for exactly ${name.slice(1)}, which the format has no place for`,
      );
    }
  }
  return forms;
}

export function fromFileForms(
  forms: FileForms,
  lang: string,
  style: PluralStyle,
  ordinal = false,
): Plural {
  if (!forms.has("other")) throw new Unholdable('has no form "other"');
  const named = [...forms].map(
    ([name, parts]) => [messageFormName(name, lang, style, ordinal), parts] as const,
  );
  return { variable: DEFAULT_VARIABLE, ordinal, forms: new Map(named) };
}

export function messageFormName(
  name: Category,
  lang: string,
  style: PluralStyle,
  ordinal: boolean,
): string {
  const isExactZero =
    name === "zero" &&
    style.zeroMeansExactlyZero &&
    !ordinal &&
    !categoriesOf(lang).includes("zero");
  return isExactZero ? "=0" : name;
}

export function withEveryCategory(
  forms: FileForms,
  lang: string,
  ordinal: boolean,
): ReadonlyMap<Category, readonly Part[]> {
  const other = forms.get("other") ?? [];
  const names = new Set<Category>([...categoriesOf(lang, ordinal), ...forms.keys()]);
  return new Map([...names].sort(byCategory).map((name) => [name, forms.get(name) ?? other]));
}

export function variableOf(text: string): string | null {
  try {
    return readPlural(text)?.variable ?? null;
  } catch (error) {
    if (error instanceof Unholdable) return null;
    throw error;
  }
}

export const onlyOther = (parts: readonly Part[]): FileForms => new Map([["other", parts]]);
