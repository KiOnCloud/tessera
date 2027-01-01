import { type MessageFormatElement, parse, TYPE } from "@formatjs/icu-messageformat-parser";

export { type MessageFormatElement, TYPE };

export type IcuVariable = { name: string; start: number; end: number };
export type IcuParse =
  { ok: true; variables: IcuVariable[]; hasBranches: boolean } | { ok: false; error: string };

const branching = /\{\s*[\p{L}_][\p{L}\p{N}_]*\s*,\s*(?:plural|select|selectordinal)\s*,/u;

const explanations: Record<string, string> = {
  MISSING_OTHER_CLAUSE: 'Every plural or select needs an "other" branch.',
  EXPECT_ARGUMENT_CLOSING_BRACE: "A { is never closed with }.",
  UNCLOSED_QUOTE_IN_ARGUMENT_STYLE: "A quote inside a placeholder is never closed.",
  EMPTY_ARGUMENT: "A placeholder is empty: {}.",
  MALFORMED_ARGUMENT: "A placeholder is not written as {name}.",
  EXPECT_PLURAL_ARGUMENT_SELECTOR: "A plural needs branches such as one {…} other {…}.",
  EXPECT_SELECT_ARGUMENT_SELECTOR: "A select needs branches such as male {…} other {…}.",
  EXPECT_PLURAL_ARGUMENT_SELECTOR_FRAGMENT: "A plural branch needs its text inside { }.",
  EXPECT_SELECT_ARGUMENT_SELECTOR_FRAGMENT: "A select branch needs its text inside { }.",
  INVALID_PLURAL_ARGUMENT_SELECTOR:
    "A plural branch name is not valid. Use zero, one, two, few, many, other or =1.",
  DUPLICATE_PLURAL_ARGUMENT_SELECTOR: "The same plural branch appears twice.",
  DUPLICATE_SELECT_ARGUMENT_SELECTOR: "The same select branch appears twice.",
  UNMATCHED_CLOSING_TAG: "A } has no matching {.",
};

export function looksBranching(text: string): boolean {
  return branching.test(text);
}

export function findBranchHeads(text: string): IcuVariable[] {
  const heads = new RegExp(branching.source, "gu");
  return [...text.matchAll(heads)].map((match) => {
    const name = match[0].slice(1).split(",")[0]?.trim() ?? "";
    const start = text.indexOf(name, match.index);
    return { name, start, end: start + name.length };
  });
}

function collect(
  text: string,
  elements: readonly MessageFormatElement[],
  found: { variables: IcuVariable[]; hasBranches: boolean },
): void {
  for (const element of elements) {
    if (element.type === TYPE.literal || element.type === TYPE.pound) continue;
    const offset = element.location?.start.offset ?? 0;
    const start = text.indexOf(element.value, offset);
    found.variables.push({
      name: element.value,
      start,
      end: start + element.value.length,
    });
    if (element.type === TYPE.plural || element.type === TYPE.select) {
      found.hasBranches = true;
      for (const option of Object.values(element.options)) {
        collect(text, option.value, found);
      }
    }
  }
}

const parseElements = (text: string) => parse(text, { ignoreTag: true, captureLocation: true });

export function readElements(text: string): MessageFormatElement[] | null {
  try {
    return parseElements(text);
  } catch {
    return null;
  }
}

export function parseIcu(text: string): IcuParse {
  try {
    const found = { variables: [], hasBranches: false };
    collect(text, parseElements(text), found);
    return { ok: true, ...found };
  } catch (error) {
    const kind = error instanceof Error ? error.message : "";
    return {
      ok: false,
      error: explanations[kind] ?? "The plural or select syntax cannot be read.",
    };
  }
}
