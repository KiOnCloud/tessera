import { type MessageFormatElement, TYPE } from "@formatjs/icu-messageformat-parser";
import { looksBranching, readElements } from "./qa/icu";
import { extractPlaceholders, type PlaceholderSyntax } from "./qa/placeholders";

export const ANY_VALUE = "…";

const LETTERS_THAT_TELL = 12;
const tags = /<\/?[A-Za-z\d][^<>]*>/g;
const otherSigns = /[^\p{L}\p{N}\p{M}]+/gu;
const afterColon = /[:：].*$/su;
const countBehind = /[\s(]+\p{Nd}+\)?\s*$/u;

const isBranching = (element: MessageFormatElement) =>
  element.type === TYPE.plural || element.type === TYPE.select;

const written = (elements: readonly MessageFormatElement[]): string =>
  elements.map((element) => (element.type === TYPE.literal ? element.value : ANY_VALUE)).join("");

function branchesOf(text: string): string[] | null {
  const elements = readElements(text);
  if (elements === null) return [text];
  const [branching, another] = elements.filter(isBranching);
  if (branching === undefined) return [written(elements)];
  if (another !== undefined || !("options" in branching)) return null;
  const options = Object.values(branching.options).map(({ value }) => value);
  if (options.some((value) => value.some(isBranching))) return null;
  return options.map((value) =>
    written(elements.flatMap((element) => (element === branching ? value : [element]))),
  );
}

function withAnyValues(text: string, syntax: PlaceholderSyntax): string {
  let shown = text;
  for (const { start, end } of extractPlaceholders(text, syntax).reverse()) {
    shown = `${shown.slice(0, start)}${ANY_VALUE}${shown.slice(end)}`;
  }
  return shown;
}

const asOneLine = (text: string) => text.replace(tags, "").replace(/\s+/g, " ").trim();

export function waysToShow(text: string, syntax: PlaceholderSyntax): string[] | null {
  const ways =
    syntax !== "none" && looksBranching(text) ? branchesOf(text) : [withAnyValues(text, syntax)];
  return ways?.map(asOneLine) ?? null;
}

const lettersOf = (text: string) => text.normalize("NFKC").toLowerCase().replace(otherSigns, "");

function shows(seen: string, way: string): boolean {
  const got = lettersOf(seen);
  const [first = "", ...rest] = way.split(ANY_VALUE).map(lettersOf);
  if (!got.startsWith(first)) return got.length >= LETTERS_THAT_TELL && first.startsWith(got);
  if (first.length >= LETTERS_THAT_TELL) return true;
  const last = rest.pop();
  if (last === undefined) return got === first;
  let at = first.length;
  for (const part of rest) {
    const found = got.indexOf(part, at);
    if (found < 0) return false;
    at = found + part.length;
  }
  return got.length - last.length >= at && got.endsWith(last);
}

export function isSameText(seen: string, ways: readonly string[] | null): boolean {
  if (lettersOf(seen) === "") return false;
  if (ways === null) return true;
  return [seen, seen.replace(afterColon, ""), seen.replace(countBehind, "")].some((form) =>
    ways.some((way) => shows(form, way)),
  );
}

export const hasLetters = (ways: readonly string[] | null): boolean =>
  ways === null || ways.some((way) => lettersOf(way) !== "");
