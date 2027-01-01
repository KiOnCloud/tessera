import { FormatError } from "./types";

export type Edit = { start: number; end: number; text: string };

export const BOM = "\uFEFF";

export function applyEdits(source: string, edits: readonly Edit[]): string {
  let written = "";
  let at = 0;
  for (const edit of [...edits].sort((a, b) => a.start - b.start)) {
    written += source.slice(at, Math.max(at, edit.start)) + edit.text;
    at = Math.max(at, edit.end);
  }
  return written + source.slice(at);
}

export function failAt(source: string, at: number, message: string): never {
  const before = source.slice(0, at);
  const line = before.split("\n").length;
  const column = at - before.lastIndexOf("\n");
  throw new FormatError(`Line ${line}, column ${column}: ${message}`);
}

export const newlineOf = (source: string) => (source.includes("\r\n") ? "\r\n" : "\n");

export function indentBefore(source: string, at: number): string | null {
  let start = at;
  while (start > 0 && " \t".includes(source.charAt(start - 1))) start--;
  const isLineStart = start === 0 || "\n\r\uFEFF".includes(source.charAt(start - 1));
  return isLineStart ? source.slice(start, at) : null;
}

export function removeWithItsLine(source: string, start: number, end: number): Edit {
  const indent = indentBefore(source, start);
  const rest = /[ \t]*(?:\r\n|\n|\r|$)/y;
  rest.lastIndex = end;
  const tail = rest.exec(source);
  if (indent === null || tail === null) return { start, end, text: "" };
  return { start: start - indent.length, end: end + tail[0].length, text: "" };
}

export function insertLinesBefore(source: string, at: number, lines: string, indent: string): Edit {
  const before = indentBefore(source, at);
  if (before === null) return { start: at, end: at, text: lines };
  const start = at - before.length;
  return { start, end: start, text: `${indent}${lines}${newlineOf(source)}` };
}

export function standsRightAbove(source: string, end: number, start: number): boolean {
  return /^[ \t]*(?:\r\n|\n|\r)[ \t]*$/.test(source.slice(end, start));
}

const LONE_SURROGATE = /\p{Surrogate}/u;

export const hasLoneSurrogate = (text: string) => LONE_SURROGATE.test(text);

export const NOT_ASCII = /[^\p{ASCII}]/gu;

export const isAsciiOnly = (text: string) => !/[^\p{ASCII}\uFEFF]/u.test(text);

export const escapeUnits =
  (prefix: string, digits = 4) =>
  (found: string): string => {
    let escaped = "";
    for (let at = 0; at < found.length; at++) {
      escaped += prefix + found.charCodeAt(at).toString(16).toUpperCase().padStart(digits, "0");
    }
    return escaped;
  };

export function lineIndentAt(source: string, at: number): string {
  const start = source.lastIndexOf("\n", at - 1) + 1;
  return /^\uFEFF?([ \t]*)/.exec(source.slice(start, at))?.[1] ?? "";
}

export function lineEndAfter(source: string, at: number): number {
  const end = source.indexOf("\n", at);
  return end < 0 ? source.length : end + 1;
}
