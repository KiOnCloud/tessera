import type { MessageFormatElement } from "@formatjs/icu-messageformat-parser";
import { TYPE } from "@formatjs/icu-messageformat-parser";
import { Unholdable } from "./file-format";
import {
  type Category,
  escapeMessageText,
  type FileForms,
  isBranching,
  joinBranches,
  messageFormName,
  type Part,
  type PluralStyle,
  parseMessage,
  toFileForms,
  withEveryCategory,
} from "./plurals";
import {
  type CompareForms,
  numberTokenOf,
  readPrintfForms,
  writePrintfForms,
} from "./printf-plurals";

export type AppleVariable = { type: string | undefined; forms: ReadonlyMap<Category, string> };

export type AppleFormat = { format: string; variables: ReadonlyMap<string, AppleVariable> };

export const APPLE_PLURALS: PluralStyle = {
  zeroMeansExactlyZero: true,
  needsEveryCategory: false,
  takesOrdinals: false,
};

const MAX_NESTING = 4;
const MAX_EXPANDED_LENGTH = 100_000;
const DEFAULT_TYPE = "lld";
const VARIABLE = /%(?:(\d+)\$)?#@([^@]*)@/g;
const OTHER_VALUE = /%(?!%|(?:\d+\$)?#@)(?:\d+\$)?[-+0#]*\d*(?:\.\d+)?[a-zA-Z@]/;

export function messageFromApple(apple: AppleFormat, lang: string): string {
  let length = 0;

  const expand = (text: string, isInPlural: boolean, depth: number): string => {
    let written = "";
    let at = 0;
    for (const found of text.matchAll(VARIABLE)) {
      written += escapeMessageText(text.slice(at, found.index), isInPlural);
      written += branchesOf(found[2] ?? "", depth);
      at = found.index + found[0].length;
    }
    const rest = escapeMessageText(text.slice(at), isInPlural);
    length += rest.length;
    if (length > MAX_EXPANDED_LENGTH) throw new Unholdable("has plurals that expand too far");
    return written + rest;
  };

  const branchesOf = (name: string, depth: number): string => {
    const variable = apple.variables.get(name);
    if (variable === undefined) {
      throw new Unholdable(`uses the variable ${name}, which the file does not define`);
    }
    if (!/^\w+$/.test(name)) throw new Unholdable(`has a variable with the name "${name}"`);
    if (depth >= MAX_NESTING) throw new Unholdable("has plurals nested too deep");
    if (!variable.forms.has("other")) throw new Unholdable(`has no form "other" for ${name}`);
    const bodies = [...readPrintfForms(variable.forms)].map(([category, parts]) => {
      const body = parts
        .map((part) => {
          if (part.kind === "count") return "#";
          return part.kind === "text" ? expand(part.value, true, depth + 1) : `{${part.source}}`;
        })
        .join("");
      return [messageFormName(category, lang, APPLE_PLURALS, false), body] as const;
    });
    return joinBranches(name, false, new Map(bodies));
  };

  const message = expand(apple.format, false, 0);
  if (!isBranching(message)) throw new Unholdable("has no plural");
  return message;
}

type VariableForms = Map<string, FileForms>;

function readMessage(message: string, lang: string): { format: Part[]; variables: VariableForms } {
  const variables: VariableForms = new Map();

  const convert = (
    elements: readonly MessageFormatElement[],
    variable: string | null,
    depth: number,
  ): Part[] =>
    elements.map((element): Part => {
      if (element.type === TYPE.literal) return { kind: "text", value: element.value };
      if (element.type === TYPE.pound) return { kind: "count" };
      if (element.type === TYPE.argument && element.value === variable) return { kind: "count" };
      if (element.type === TYPE.select) {
        throw new Unholdable("has a select, which the format has no form for");
      }
      if (element.type !== TYPE.plural) {
        const start = element.location?.start.offset ?? 0;
        const end = element.location?.end.offset ?? 0;
        return { kind: "argument", source: message.slice(start + 1, end - 1).trim() };
      }
      if (element.offset !== 0) {
        throw new Unholdable("has a plural with an offset, which the format has no place for");
      }
      if (depth >= MAX_NESTING) throw new Unholdable("has plurals nested too deep");
      const name = element.value;
      const forms = toFileForms(
        {
          ordinal: element.pluralType === "ordinal",
          forms: new Map(
            Object.entries(element.options).map(([key, option]) => [
              key,
              convert(option.value, name, depth + 1),
            ]),
          ),
        },
        lang,
        APPLE_PLURALS,
      );
      const known = variables.get(name);
      if (known !== undefined && JSON.stringify([...known]) !== JSON.stringify([...forms])) {
        throw new Unholdable(`has two different plurals for {${name}}`);
      }
      variables.set(name, forms);
      return { kind: "text", value: `%#@${name}@` };
    });

  return { format: convert(parseMessage(message), null, 0), variables };
}

const partText = (parts: readonly Part[]) =>
  parts
    .map((part) => {
      if (part.kind === "count") return "";
      return part.kind === "text" ? part.value : `{${part.source}}`;
    })
    .join("");

export function appleFromMessage(
  message: string,
  lang: string,
  typeOf: (variable: string) => string | undefined,
): AppleFormat | null {
  if (!isBranching(message)) return null;
  const { format, variables } = readMessage(message, lang);
  return {
    format: partText(format),
    variables: new Map(
      [...variables].map(([name, forms]) => {
        const type = typeOf(name) ?? DEFAULT_TYPE;
        return [name, { type, forms: writePrintfForms(forms, `%${type}`) }];
      }),
    ),
  };
}

export const ONE_TEXT_FOR_EVERY_NUMBER =
  "is one text for every number, and is written as a form of the plural";

export function numberTypeOf(variable: AppleVariable | undefined): string | undefined {
  if (variable === undefined) return undefined;
  const token = numberTokenOf(variable.forms.values());
  return token?.replace(/^%(?:\d+\$)?/, "") ?? variable.type;
}

const variablesIn = (format: string) =>
  [...format.matchAll(VARIABLE)].map(([, position, name]) => ({ position, name: name ?? "" }));

export function keepValueOrder(format: string, reference: string): string {
  const wanted = variablesIn(reference);
  const given = variablesIn(format);
  const positions = new Map(
    wanted.map(({ name, position }, index) => [name, position ?? String(index + 1)]),
  );
  const isNumbered = wanted.some(({ position }) => position !== undefined);
  const isSameOrder = given.every(({ name }, index) => wanted[index]?.name === name);
  if (isSameOrder && !isNumbered) return format;
  if (!isSameOrder && OTHER_VALUE.test(format)) {
    throw new Unholdable("has its numbers in another order than the source, beside other values");
  }
  return format.replace(VARIABLE, (found, _, name: string) => {
    const position = positions.get(name);
    return position === undefined ? found : `%${position}$#@${name}@`;
  });
}

export function comparedApple(compare: CompareForms, text: string, lang: string): string {
  try {
    if (!isBranching(text)) return JSON.stringify(text);
    const { format, variables } = readMessage(text, lang);
    const comparable = [...variables].map(([name, forms]) => [
      name,
      [...compare(withEveryCategory(forms, lang, false))].sort(),
    ]);
    return JSON.stringify([partText(format), comparable.sort()]);
  } catch (error) {
    if (error instanceof Unholdable) return JSON.stringify(text);
    throw error;
  }
}
