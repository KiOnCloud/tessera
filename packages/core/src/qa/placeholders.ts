import { findBranchHeads, type IcuVariable, looksBranching, parseIcu } from "./icu";

export const PLACEHOLDER_SYNTAXES = ["icu", "json", "none"] as const;
export type PlaceholderSyntax = (typeof PLACEHOLDER_SYNTAXES)[number];

export type Placeholder = {
  token: string;
  start: number;
  end: number;
  counted: boolean;
};

export type PlaceholderDifference = { missing: string[]; extra: string[] };

const i18nextPattern = /\{\{\s*-?\s*([^{}\s,]+)\s*(?:,[^{}]*)?\}\}/g;
const bracePattern =
  /'\{[^{}]*\}'|\{\s*(\d+|[\p{L}_][\p{L}\p{N}_.-]*)\s*(?:,[^{}]*|(?<=\{\d+):[^{}]*)?\}/gu;
const printfPattern =
  /%%|(?<![0-9])%(?:(\d+)\$)?[-+0#]*\d*(?:\.\d+)?((?:hh?|ll?|[qztjL])?[sdiufxXc@])/g;

export function findI18next(text: string): Placeholder[] {
  return [...text.matchAll(i18nextPattern)].map((match) => ({
    token: `{{${match[1]}}}`,
    start: match.index,
    end: match.index + match[0].length,
    counted: false,
  }));
}

export function findBraces(text: string): Placeholder[] {
  return [...text.matchAll(bracePattern)].flatMap((match) =>
    match[1] === undefined
      ? []
      : [
          {
            token: `{${match[1]}}`,
            start: match.index,
            end: match.index + match[0].length,
            counted: false,
          },
        ],
  );
}

export function findPrintf(text: string): Placeholder[] {
  return [...text.matchAll(printfPattern)].flatMap((match) => {
    const [whole, position, conversion] = match;
    if (conversion === undefined) return [];
    return [
      {
        token: position === undefined ? `%${conversion}` : `%${position}$${conversion}`,
        start: match.index,
        end: match.index + whole.length,
        counted: position === undefined,
      },
    ];
  });
}

const fromVariable = (variable: IcuVariable): Placeholder => ({
  token: `{${variable.name}}`,
  start: variable.start,
  end: variable.end,
  counted: false,
});

function findIcuVariables(text: string): Placeholder[] | null {
  if (!looksBranching(text)) return null;
  const parsed = parseIcu(text);
  return parsed.ok
    ? parsed.variables.map(fromVariable)
    : [...findBranchHeads(text).map(fromVariable), ...findBraces(text)];
}

function blankOut(text: string, found: readonly Placeholder[]): string {
  let blanked = text;
  for (const { start, end } of found) {
    blanked = blanked.slice(0, start) + " ".repeat(end - start) + blanked.slice(end);
  }
  return blanked;
}

const inOrder = (found: Placeholder[]) => found.sort((a, b) => a.start - b.start);

export function extractPlaceholders(text: string, syntax: PlaceholderSyntax): Placeholder[] {
  if (syntax === "none") return [];
  const branching = findIcuVariables(text);
  if (branching !== null) return inOrder(branching);
  if (syntax === "icu") return findBraces(text);

  const doubled = findI18next(text);
  const rest = blankOut(text, doubled);
  return inOrder([...doubled, ...findBraces(rest), ...findPrintf(rest)]);
}

function tally(found: readonly Placeholder[]): Map<string, number> {
  const counts = new Map<string, number>();
  for (const { token, counted } of found) {
    counts.set(token, counted ? (counts.get(token) ?? 0) + 1 : 1);
  }
  return counts;
}

const unnumbered = /^%[a-zA-Z@]+$/;
const numbered = /^%\d+\$/;
const hasToken = (found: readonly Placeholder[], pattern: RegExp) =>
  found.some(({ token }) => pattern.test(token));

function numberedLike(
  found: readonly Placeholder[],
  other: readonly Placeholder[],
): readonly Placeholder[] {
  if (!hasToken(other, numbered) || hasToken(found, numbered)) return found;
  let position = 0;
  return found.map((placeholder) => {
    if (!unnumbered.test(placeholder.token)) return placeholder;
    position++;
    const token = `%${position}$${placeholder.token.slice(1)}`;
    return { ...placeholder, token, counted: false };
  });
}

export function comparePlaceholders(
  source: readonly Placeholder[],
  target: readonly Placeholder[],
): PlaceholderDifference {
  const wanted = tally(numberedLike(source, target));
  const given = tally(numberedLike(target, source));
  const missing = [...wanted].flatMap(([token, count]) =>
    (given.get(token) ?? 0) < count ? [token] : [],
  );
  const extra = [...given].flatMap(([token, count]) =>
    count > (wanted.get(token) ?? 0) ? [token] : [],
  );
  return { missing, extra };
}
