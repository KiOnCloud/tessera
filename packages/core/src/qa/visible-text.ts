import { type MessageFormatElement, TYPE } from "@formatjs/icu-messageformat-parser";
import type { Edit } from "./finding";
import type { GlossaryTerm } from "./glossary";
import { looksBranching, readElements } from "./icu";
import { extractPlaceholders, findPrintf, type PlaceholderSyntax } from "./placeholders";
import { pluralFormsOf, pluralKindOf } from "./plural-rules";

export const HOLE = "\uE0F0";
export const TAG = "\uE0F1";
export const LINK = "\uE0F2";

export type TokenKind = "placeholder" | "code" | "tag" | "link" | "entity" | "escape";
export type Token = { kind: TokenKind; text: string; start: number; end: number; name?: string };

export type Branch = {
  argument: string;
  name: string;
  isPlural: boolean;
  numbers: readonly number[];
};

type Piece = { at: number; start: number; length: number };

export type VisibleText = {
  text: string;
  plain: string;
  tokens: readonly Token[];
  branch: Branch | null;
  pieces: readonly Piece[];
};

export type TextPair = {
  source: VisibleText;
  target: VisibleText;
  sourceOfLastNumber: VisibleText;
  branchNumber: number | null;
  lang: string;
  sourceLang: string;
  syntax: PlaceholderSyntax;
  glossary: readonly GlossaryTerm[];
};

export type Message = {
  text: string;
  lang: string;
  syntax: PlaceholderSyntax;
  elements: readonly MessageFormatElement[] | null;
};

const attributes = `(?:\\s(?:[^<>"']|"[^"<]*"|'[^'<]*')*)?`;
const tagPattern = new RegExp(`</?(?:[A-Za-z][\\w.:-]*|\\d+)${attributes}/?>|<!--[^<>]*-->`, "g");
const linkPattern =
  /(?:https?:\/\/|www\.)(?=[a-zA-Z\d{%[])(?:[^\s<>"'`(){}\u0080-\uFFFF]|\{[^{}\s]*\})+/g;
const emailPattern = /(?<![\w.+-])[\w.+-]{1,64}@[\w-]{1,63}(?:\.[\w-]{1,63}){1,8}/g;
const bracesPattern = /\{[^{}]*\}/g;
const otherCodePattern =
  /%\([^()\s]{1,100}\)[a-zA-Z]|%[A-Za-z_][\w.]{2,60}%(?![\w$(])|\$t\([^()]*\)/g;
const entityPattern = /&(?:[a-zA-Z]{2,8}|#\d{1,6}|#x[\da-fA-F]{1,6});/g;
const escapePattern = /\\[nrt]/g;
const endOfSentence = /[\].,;:!?*_~|\\]+$/;

const findAll = (text: string, pattern: RegExp, kind: TokenKind): Token[] =>
  [...text.matchAll(pattern)].map((match) => ({
    kind,
    text: match[0],
    start: match.index,
    end: match.index + match[0].length,
  }));

const findLinks = (text: string): Token[] =>
  findAll(text, linkPattern, "link").map((link) => {
    const written = link.text.slice(-50).replace(endOfSentence, "");
    const end = link.end - (Math.min(50, link.text.length) - written.length);
    return { ...link, end, text: text.slice(link.start, end) };
  });

function outermost(tokens: readonly Token[]): Token[] {
  const ordered = [...tokens].sort((a, b) => a.start - b.start || b.end - a.end);
  const kept: Token[] = [];
  let position = 0;
  for (const token of ordered) {
    if (token.start < position) continue;
    kept.push(token);
    position = token.end;
  }
  return kept;
}

const layoutTag = /^<(?:br|hr|img|input|wbr)\b/i;
const showsText = (tag: string) => tag.endsWith("/>") && !layoutTag.test(tag);

function maskOf({ kind, text }: Token): string {
  const { length } = text;
  if (kind === "escape") return text === "\\n" ? `\n${TAG}` : TAG.repeat(length);
  if (kind === "entity") {
    return text.toLowerCase() === "&nbsp;" ? `\u00A0${TAG.repeat(length - 1)}` : TAG.repeat(length);
  }
  if (kind === "tag") return (showsText(text) ? HOLE : TAG).repeat(length);
  return (kind === "link" ? LINK : HOLE).repeat(length);
}

function mask(text: string, tokens: readonly Token[]): string {
  const parts: string[] = [];
  let position = 0;
  for (const token of tokens) {
    parts.push(text.slice(position, token.start), maskOf(token));
    position = token.end;
  }
  parts.push(text.slice(position));
  return parts.join("");
}

const mayHoldCode = /[<{%$&\\@]|:\/\/|www\./;

function readText(
  text: string,
  placeholders: readonly Token[],
  syntax: PlaceholderSyntax,
  branch: Branch | null,
  pieces: readonly Piece[],
): VisibleText {
  if (placeholders.length === 0 && !mayHoldCode.test(text)) {
    return { text, plain: text, tokens: [], branch, pieces };
  }
  const tokens = outermost([
    ...placeholders,
    ...findAll(text, tagPattern, "tag"),
    ...findLinks(text),
    ...findAll(text, emailPattern, "link"),
    ...(syntax === "none" ? [] : findAll(text, bracesPattern, "code")),
    ...(syntax === "json" ? findAll(text, otherCodePattern, "code") : []),
    ...findAll(text, entityPattern, "entity"),
    ...findAll(text, escapePattern, "escape"),
  ]);
  return { text, plain: mask(text, tokens), tokens, branch, pieces };
}

export function readMessage(text: string, lang: string, syntax: PlaceholderSyntax): Message | null {
  if (syntax === "none" || !looksBranching(text)) return { text, lang, syntax, elements: null };
  const elements = readElements(text);
  return elements === null ? null : { text, lang, syntax, elements };
}

function readWhole({ text, syntax }: Message): VisibleText {
  const placeholders = extractPlaceholders(text, syntax).map(
    ({ token, start, end }): Token => ({
      kind: "placeholder",
      name: token,
      text: text.slice(start, end),
      start,
      end,
    }),
  );
  return readText(text, placeholders, syntax, null, [{ at: 0, start: 0, length: text.length }]);
}

type Branching = Extract<MessageFormatElement, { type: TYPE.plural | TYPE.select }>;
type Step = { element: Branching; name: string };
type Path = readonly Step[];
type Selection = { values: ReadonlyMap<string, number>; names: ReadonlyMap<string, string> };

const nothingSelected: Selection = { values: new Map(), names: new Map() };

const isBranching = (element: MessageFormatElement): element is Branching =>
  element.type === TYPE.plural || element.type === TYPE.select;

function* branchPaths(elements: readonly MessageFormatElement[], outer: Path): Generator<Path> {
  for (const element of elements) {
    if (!isBranching(element)) continue;
    for (const [name, option] of Object.entries(element.options)) {
      const path = [...outer, { element, name }];
      if (option.value.some(isBranching)) yield* branchPaths(option.value, path);
      else yield path;
    }
  }
}

const exactNumberOf = (name: string) => (/^=\d+$/.test(name) ? Number(name.slice(1)) : null);

function numbersOf({ element, name }: Step, lang: string): number[] {
  if (element.type === TYPE.select) return [];
  const exact = exactNumberOf(name);
  if (exact !== null) return [exact];
  const offset = element.offset ?? 0;
  const numbers = pluralFormsOf(lang, pluralKindOf(element))?.numbersOf.get(name) ?? [];
  return numbers
    .map((value) => value + offset)
    .filter((value) => !Object.hasOwn(element.options, `=${value}`));
}

function exampleNumber(step: Step, lang: string): number | undefined {
  const { element, name } = step;
  if (element.type === TYPE.select) return undefined;
  const one = 1 + (element.offset ?? 0);
  const numbers = numbersOf(step, lang);
  return name === "one" && (numbers.length === 0 || numbers.includes(one)) ? one : numbers.at(-1);
}

function chooseBranch(element: Branching, { values, names }: Selection, lang: string): string {
  const has = (name: string) => Object.hasOwn(element.options, name);
  const name = names.get(element.value);
  if (name !== undefined && has(name)) return name;
  const value = values.get(element.value);
  if (element.type === TYPE.select || value === undefined) return "other";
  if (has(`=${value}`)) return `=${value}`;
  const forms = pluralFormsOf(lang, pluralKindOf(element));
  const category = forms?.select(value - (element.offset ?? 0)) ?? "other";
  return has(category) ? category : "other";
}

function render(
  { text, syntax, lang }: Message,
  elements: readonly MessageFormatElement[],
  selection: Selection,
  path: Path,
  branch: Branch | null,
): VisibleText {
  const forced = new Map(path.map(({ element, name }) => [element, name]));
  const pieces: Piece[] = [];
  const placeholders: Token[] = [];
  let shown = "";

  const add = (element: MessageFormatElement, name: string | null) => {
    const start = element.location?.start.offset ?? 0;
    const end = element.location?.end.offset ?? start;
    const slice = text.slice(start, end);
    const at = shown.length;
    const last = pieces.at(-1);
    if (last !== undefined && last.start + last.length === start) last.length += slice.length;
    else pieces.push({ at, start, length: slice.length });
    shown += slice;
    if (name !== null) {
      placeholders.push({ kind: "placeholder", name, text: slice, start: at, end: shown.length });
    } else if (syntax === "json") {
      for (const found of findPrintf(slice)) {
        placeholders.push({
          kind: "placeholder",
          name: found.token,
          text: slice.slice(found.start, found.end),
          start: at + found.start,
          end: at + found.end,
        });
      }
    }
  };

  const walk = (children: readonly MessageFormatElement[], counted: string) => {
    for (const element of children) {
      if (element.type === TYPE.literal) add(element, null);
      else if (element.type === TYPE.pound) add(element, `{${counted}}`);
      else if (isBranching(element)) {
        const name = forced.get(element) ?? chooseBranch(element, selection, lang);
        const option = element.options[name];
        if (option !== undefined) {
          walk(option.value, element.type === TYPE.plural ? element.value : counted);
        }
      } else add(element, `{${element.value}}`);
    }
  };
  walk(elements, "");
  return readText(shown, placeholders, syntax, branch, pieces);
}

const readFor = (message: Message, selection: Selection): VisibleText =>
  message.elements === null
    ? readWhole(message)
    : render(message, message.elements, selection, [], null);

const mostCharactersToCompare = 300_000;

export function pairBranches(
  source: Message,
  target: Message,
  glossary: readonly GlossaryTerm[],
): TextPair[] {
  const shared = { lang: target.lang, sourceLang: source.lang, syntax: target.syntax, glossary };
  const wholePair = (): TextPair => {
    const sourceText = readFor(source, nothingSelected);
    return {
      ...shared,
      source: sourceText,
      sourceOfLastNumber: sourceText,
      target: readFor(target, nothingSelected),
      branchNumber: null,
    };
  };
  if (target.elements === null) return [wholePair()];

  const charactersPerBranch = source.text.length + target.text.length + 1;
  const most = Math.max(2, Math.floor(mostCharactersToCompare / charactersPerBranch));
  const isSameText = source.text === target.text;
  const pairs: TextPair[] = [];
  for (const path of branchPaths(target.elements, [])) {
    if (pairs.length >= most) break;
    const innermost = path.at(-1);
    if (innermost === undefined) continue;
    const values = new Map<string, number>();
    const names = new Map<string, string>();
    for (const step of [...path].reverse()) {
      const { value } = step.element;
      if (values.has(value) || names.has(value)) continue;
      const number = exampleNumber(step, target.lang);
      if (number === undefined || isSameText) names.set(value, step.name);
      else values.set(value, number);
    }
    const argument = innermost.element.value;
    const numbers = numbersOf(innermost, target.lang);
    const lastNumber = numbers.at(-1);
    const sourceText = readFor(source, { values, names });
    pairs.push({
      ...shared,
      source: sourceText,
      sourceOfLastNumber:
        lastNumber === undefined || lastNumber === values.get(argument)
          ? sourceText
          : readFor(source, { values: new Map([...values, [argument, lastNumber]]), names }),
      target: render(target, target.elements, { values, names }, path, {
        argument,
        name: innermost.name,
        isPlural: innermost.element.type === TYPE.plural,
        numbers,
      }),
      branchNumber: values.get(argument) ?? null,
    });
  }
  return pairs.length === 0 ? [wholePair()] : pairs;
}

const largestNumberWrittenAsWord = 100;

export function isForOneNumber({ branch }: VisibleText): boolean {
  if (branch === null || !branch.isPlural) return false;
  const [first, second] = branch.numbers;
  if (first === undefined) return branch.name !== "other";
  return second === undefined && first <= largestNumberWrittenAsWord;
}

function pieceAt(pieces: readonly Piece[], position: number): Piece | undefined {
  return pieces.findLast((piece) => piece.at <= position);
}

export function editInMessage({ pieces }: VisibleText, edit: Edit): Edit | null {
  const isInsertion = edit.start === edit.end;
  const anchor = isInsertion ? Math.max(0, edit.start - 1) : edit.start;
  const piece = pieceAt(pieces, anchor);
  if (piece === undefined || edit.end > piece.at + piece.length) return null;
  const shift = piece.start - piece.at;
  return { start: edit.start + shift, end: edit.end + shift, text: edit.text };
}
