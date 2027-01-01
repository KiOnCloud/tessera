import { Unholdable } from "./file-format";
import {
  type Category,
  categoriesOf,
  type FileForms,
  fromFileForms,
  isBranching,
  joinText,
  onlyOther,
  type Part,
  type PluralStyle,
  readPlural,
  toFileForms,
  variableOf,
  withEveryCategory,
  writePlural,
} from "./plurals";

const CONVERSION =
  /%%|%(?:(\d+)\$)?(?:\((\w+)\))?[-+0#]*\d*(?:\.\d+)?(?:hh|h|ll|l|q|z|t|j|L)?([a-zA-Z@])/g;
const TRAILING_PERCENTS = /(?<!%)%+$/;
const ARGUMENT = /\{([\p{L}_][\p{L}\p{N}_]*)\}/gu;

const isInteger = (conversion: string) => "diu".includes(conversion);

type NumberToken = { token: string; isUnnumbered: boolean };

function numberTokenIn(forms: readonly string[]): NumberToken | null {
  const tokens = new Set<string>();
  let isRepeated = false;
  for (const form of forms) {
    const unnumbered = [...form.matchAll(CONVERSION)].flatMap(([token, position, name, kind]) => {
      if (kind === undefined || !isInteger(kind)) return [];
      tokens.add(token);
      return position === undefined && name === undefined ? [token] : [];
    });
    if (unnumbered.length > 1) isRepeated = true;
  }
  const [token, another] = tokens;
  if (token === undefined || another !== undefined || isRepeated) return null;
  return { token, isUnnumbered: !/^%(?:\d+\$|\()/.test(token) };
}

function textParts(text: string): Part[] {
  const parts: Part[] = [];
  let at = 0;
  for (const found of text.matchAll(ARGUMENT)) {
    parts.push({ kind: "text", value: text.slice(at, found.index) });
    parts.push({ kind: "argument", source: found[1] ?? "" });
    at = found.index + found[0].length;
  }
  parts.push({ kind: "text", value: text.slice(at) });
  return parts.filter((part) => part.kind !== "text" || part.value !== "");
}

function readForm(text: string, token: string | undefined): Part[] {
  if (token === undefined) return textParts(text);
  const parts: Part[] = [];
  let at = 0;
  for (const found of text.matchAll(CONVERSION)) {
    if (found[0] !== token) continue;
    parts.push(...textParts(text.slice(at, found.index)), { kind: "count" });
    at = found.index + token.length;
  }
  return [...parts, ...textParts(text.slice(at))];
}

export function readPrintfForms<Name extends string | number>(
  forms: ReadonlyMap<Name, string>,
): Map<Name, Part[]> {
  const number = numberTokenIn([...forms.values()]);
  return new Map([...forms].map(([name, text]) => [name, readForm(text, number?.token)]));
}

function writeParts(parts: readonly Part[], token: string): string {
  let percentSigns = 0;
  const written = parts.map((part) => {
    if (part.kind === "text") {
      const trailing = part.value.length - part.value.replace(TRAILING_PERCENTS, "").length;
      percentSigns = trailing + (trailing === part.value.length ? percentSigns : 0);
      return part.value;
    }
    if (part.kind === "count" && token.startsWith("%") && percentSigns % 2 === 1) {
      throw new Unholdable("has a % right before its number, which would hide the number");
    }
    percentSigns = 0;
    return part.kind === "count" ? token : `{${part.source}}`;
  });
  return written.join("");
}

const countsIn = (parts: readonly Part[]) => parts.filter((part) => part.kind === "count").length;

const hasUnnumbered = (parts: readonly Part[]) =>
  parts.some(
    (part) =>
      part.kind === "text" &&
      [...part.value.matchAll(CONVERSION)].some(
        ([, position, name, kind]) =>
          kind !== undefined && position === undefined && name === undefined,
      ),
  );

const positionsIn = (parts: readonly Part[]) =>
  parts.flatMap((part) =>
    part.kind === "text"
      ? [...part.value.matchAll(/%(\d+)\$/g)].map(([, position]) => position)
      : [],
  );

function tokenFor(forms: ReadonlyMap<string | number, readonly Part[]>, token: string): string {
  if (!/^%(?!\d+\$|\()/.test(token)) return token;
  const all = [...forms.values()];
  const isRepeated = all.some((parts) => countsIn(parts) > 1);
  const positions = all.flatMap(positionsIn);
  if (!isRepeated && positions.length === 0) return token;
  if (positions.includes("1")) {
    throw new Unholdable("has numbered placeholders, and nothing says which number counts");
  }
  if (all.some(hasUnnumbered)) {
    throw new Unholdable(
      "prints its number more than once beside a placeholder without a position, such as %1$s",
    );
  }
  return token.replace("%", "%1$");
}

export function writePrintfForms<Name extends string | number>(
  forms: ReadonlyMap<Name, readonly Part[]>,
  token: string,
): Map<Name, string> {
  const printed = tokenFor(forms, token);
  return new Map([...forms].map(([name, parts]) => [name, writeParts(parts, printed)]));
}

export const numberTokenOf = (forms: Iterable<string>): string | undefined => {
  const found = numberTokenIn([...forms]);
  return found === null ? undefined : found.token;
};

export function messageFromForms(
  forms: ReadonlyMap<Category, string>,
  lang: string,
  style: PluralStyle,
): string {
  return writePlural(fromFileForms(readPrintfForms(forms), lang, style));
}

function formsFromMessage(text: string, lang: string, style: PluralStyle): FileForms | null {
  const plural = readPlural(text);
  return plural === null ? null : toFileForms(plural, lang, style);
}

const plainForm = (text: string): FileForms =>
  onlyOther(readPrintfForms(new Map([["other", text]])).get("other") ?? []);

export function updatedForms(
  current: ReadonlyMap<Category, string>,
  text: string,
  lang: string,
  style: PluralStyle,
  fallbackToken: string,
): Map<Category, string> {
  const forms = new Map(formsFromMessage(text, lang, style) ?? plainForm(text));
  const other = forms.get("other") ?? [];
  const needed = categoriesOf(lang);
  for (const category of current.keys()) {
    if (!forms.has(category) && needed.includes(category)) forms.set(category, other);
  }
  return writePrintfForms(forms, numberTokenOf(current.values()) ?? fallbackToken);
}

const ARGUMENT_MARK = "\uE000";

const markArguments = (parts: readonly Part[]): Part[] =>
  parts.map((part) =>
    part.kind === "argument" ? { kind: "text", value: `${ARGUMENT_MARK}${part.source}` } : part,
  );

export function comparableForms<Name extends string>(
  forms: ReadonlyMap<Name, readonly Part[]>,
): Map<Name, string> {
  const marked = new Map([...forms].map(([name, parts]) => [name, markArguments(parts)]));
  const written = writePrintfForms(marked, "%d");
  const readBack = readPrintfForms(written);
  const isNumberHidden = [...marked].some(
    ([name, parts]) => countsIn(readBack.get(name) ?? []) < countsIn(parts),
  );
  if (isNumberHidden) throw new Unholdable("has a text that looks like its number");
  const token = numberTokenIn([...written.values()])?.token;
  if (token === undefined) return written;
  return new Map([...written].map(([name, form]) => [name, form.replaceAll(token, "%d")]));
}

export type CompareForms = typeof comparableForms;

export const exactForms: CompareForms = (forms) =>
  new Map([...forms].map(([name, parts]) => [name, JSON.stringify(joinText(parts))]));

export function printfPlurals(style: PluralStyle) {
  const compared =
    (compare: CompareForms) =>
    (text: string, lang: string): string => {
      try {
        const forms = isBranching(text) ? formsFromMessage(text, lang, style) : plainForm(text);
        const complete = withEveryCategory(forms ?? plainForm(text), lang, false);
        return JSON.stringify([...compare(complete)].sort());
      } catch (error) {
        if (error instanceof Unholdable) return JSON.stringify(text);
        throw error;
      }
    };
  return { variableOf, canonical: compared(comparableForms), exact: compared(exactForms) };
}
