import {
  defineTextFormat,
  type FileEditor,
  hasExtension,
  hasNoTellingExtension,
  type OpenOptions,
  Unholdable,
} from "./file-format";
import {
  applyEdits,
  type Edit,
  escapeUnits,
  failAt,
  isAsciiOnly,
  NOT_ASCII,
  newlineOf,
  removeWithItsLine,
} from "./text-edits";
import type { Entry } from "./types";

type Span = { start: number; end: number };
type Unit = Span & {
  name: string;
  text: string;
  separator: string;
  valueAt: number;
  comment: Span | null;
};

const SPACES = " \t\f";
const BREAKS = "\r\n";
const ASSIGNMENT = /^[ \t]*[\w.-]+[ \t]*=/;
const LINE_BREAK = /\r\n?|\n/;
const ESCAPE = /\\(?:(?:\r\n?|\n)[ \t\f]*|u([0-9a-fA-F]{4})|([\s\S]?))/g;
const JOINED_LINE = /\\(\r\n?|\n)([ \t\f]*)/;
const NAMED_ESCAPES: Record<string, string> = { t: "\t", n: "\n", r: "\r", f: "\f" };
const NAMED_CHARACTERS: Record<string, string> = {
  "\\": "\\\\",
  "\t": "\\t",
  "\n": "\\n",
  "\r": "\\r",
  "\f": "\\f",
};

const isOneOf = (characters: string, character: string) =>
  character !== "" && characters.includes(character);

const breakLength = (source: string, at: number) => (source.startsWith("\r\n", at) ? 2 : 1);

function decode(source: string, start: number, end: number): string {
  return source
    .slice(start, end)
    .replace(
      ESCAPE,
      (_, hex: string | undefined, character: string | undefined, offset: number) => {
        if (hex !== undefined) return String.fromCharCode(Number.parseInt(hex, 16));
        if (character === "u") {
          return failAt(source, start + offset, "\\u needs four hexadecimal digits after it.");
        }
        return NAMED_ESCAPES[character ?? ""] ?? character ?? "";
      },
    );
}

function afterEscape(source: string, at: number): number {
  return Math.min(at + 1 + breakLength(source, at + 1), source.length);
}

function endOfLine(source: string, from: number): number {
  let at = from;
  while (at < source.length && !isOneOf(BREAKS, source.charAt(at))) {
    at = source.charAt(at) === "\\" ? afterEscape(source, at) : at + 1;
  }
  return at;
}

const joinsNextLine = (source: string, at: number) =>
  source.charAt(at) === "\\" && isOneOf(BREAKS, source.charAt(at + 1));

function skipSpace(source: string, from: number): number {
  let at = from;
  for (;;) {
    if (isOneOf(SPACES, source.charAt(at))) at++;
    else if (joinsNextLine(source, at)) at = afterEscape(source, at);
    else return at;
  }
}

function endOfName(source: string, from: number, limit: number): number {
  let at = from;
  while (at < limit && !isOneOf(`=:${SPACES}`, source.charAt(at))) {
    if (joinsNextLine(source, at)) at = skipSpace(source, at);
    else at = source.charAt(at) === "\\" ? afterEscape(source, at) : at + 1;
  }
  return Math.min(at, limit);
}

function readUnits(source: string): Map<string, Unit> {
  const units = new Map<string, Unit>();
  let comment: Span | null = null;
  let at = source.startsWith("\uFEFF") ? 1 : 0;
  while (at < source.length) {
    const commentStart: number | undefined = (comment as Span | null)?.start;
    while (isOneOf(SPACES, source.charAt(at))) at++;
    const start = at;
    const first = source.charAt(at);
    if (first === "" || isOneOf(BREAKS, first)) {
      comment = null;
    } else if (first === "#" || first === "!") {
      while (at < source.length && !isOneOf(BREAKS, source.charAt(at))) at++;
      comment = { start: commentStart ?? start, end: at };
    } else {
      const end = endOfLine(source, start);
      const nameEnd = endOfName(source, start, end);
      const afterName = skipSpace(source, nameEnd);
      const hasSign = isOneOf("=:", source.charAt(afterName));
      const valueAt = Math.min(hasSign ? skipSpace(source, afterName + 1) : afterName, end);
      const name = decode(source, start, nameEnd);
      if (units.has(name)) {
        failAt(source, start, `the key "${name}" appears more than once. Keep one of them.`);
      }
      const text = decode(source, valueAt, end);
      const separator = source.slice(nameEnd, valueAt);
      units.set(name, { start, end, name, text, separator, valueAt, comment });
      comment = null;
      at = end;
    }
    if (at < source.length) at += breakLength(source, at);
  }
  return units;
}

function contextOf(source: string, { comment }: Unit): string | undefined {
  if (comment === null) return undefined;
  const text = source
    .slice(comment.start, comment.end)
    .split(LINE_BREAK)
    .map((line) => line.replace(/^[ \t\f]*[#!]+ ?/, "").trimEnd())
    .join("\n")
    .trim();
  return text === "" ? undefined : text;
}

function openProperties(source: string, options: OpenOptions): FileEditor<string> {
  const units = readUnits(source);
  const newline = newlineOf(source);
  const escapesEverything =
    options.encoding === "latin1" || (/\\u[0-9a-fA-F]{4}/.test(source) && isAsciiOnly(source));
  const separator =
    [...units.values()].find((unit) => /^[ \t]*[=:][ \t]*$/.test(unit.separator))?.separator ?? "=";
  const entries = [...units.values()].map((unit): Entry => {
    const context = contextOf(source, unit);
    return { name: unit.name, text: unit.text, ...(context === undefined ? {} : { context }) };
  });
  const edits: Edit[] = [];
  let added = "";

  const escapeWide = (text: string) =>
    escapesEverything ? text.replace(NOT_ASCII, escapeUnits("\\u")) : text;
  const encode = (text: string) =>
    escapeWide(
      text
        .replace(/[\\\t\n\r\f]/g, (found) => NAMED_CHARACTERS[found] ?? found)
        .replace(/[\p{Cc}\p{Surrogate}]/gu, escapeUnits("\\u")),
    );
  const encodeText = (text: string) => encode(text).replace(/^ /, "\\ ");
  const encodeName = (name: string) =>
    encode(name).replace(/[ =:]/g, "\\$&").replace(/^[#!]/, "\\$&");
  const encodeLike = (unit: Unit, text: string) => {
    const [, lineBreak, indent] = JOINED_LINE.exec(source.slice(unit.valueAt, unit.end)) ?? [];
    if (lineBreak === undefined || indent === undefined) return encodeText(text);
    const lines = text.split(/(?<=\n)(?=[^ \t\f\n])/);
    return lines.map(encodeText).join(`\\${lineBreak}${indent}`);
  };

  return {
    entries,
    losses: [],
    has: (name) => units.has(name),
    set(name, text) {
      const unit = units.get(name);
      if (unit === undefined) return undefined;
      const start = unit.separator === "" ? separator : "";
      edits.push({ start: unit.valueAt, end: unit.end, text: start + encodeLike(unit, text) });
      return undefined;
    },
    add({ name, text, context }) {
      if (name === "") throw new Unholdable("has no name, which a .properties file cannot hold");
      if (context !== undefined) {
        const lines = context.split(LINE_BREAK);
        added += lines.map((line) => `# ${escapeWide(line)}`.trimEnd() + newline).join("");
      }
      added += `${encodeName(name)}${separator}${encodeText(text)}${newline}`;
      return undefined;
    },
    remove(name) {
      const unit = units.get(name);
      if (unit === undefined) return;
      if (unit.comment !== null) {
        edits.push(removeWithItsLine(source, unit.comment.start, unit.comment.end));
      }
      edits.push(removeWithItsLine(source, unit.start, unit.end));
    },
    finish() {
      const isOpenEnded = source !== "" && !/[\r\n\uFEFF]$/.test(source);
      const end = { start: source.length, end: source.length };
      const text = added === "" ? "" : (isOpenEnded ? newline : "") + added;
      return applyEdits(source, [...edits, { ...end, text }]);
    },
  };
}

export const properties = defineTextFormat({
  id: "properties",
  extension: "properties",
  keepsContext: true,
  escapesSurrogates: true,
  allowsLatin1: true,
  detect(source, filename) {
    if (hasExtension(filename, "properties")) return true;
    const lines = source.replace(/^\uFEFF/, "").split(LINE_BREAK);
    return (
      hasNoTellingExtension(filename) &&
      lines.some((line) => ASSIGNMENT.test(line)) &&
      lines.every((line) => ASSIGNMENT.test(line) || /^[ \t]*(?:[#!]|$)/.test(line))
    );
  },
  blank: () => "",
  open: openProperties,
});
