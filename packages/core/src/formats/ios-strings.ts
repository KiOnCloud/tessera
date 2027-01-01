import { defineTextFormat, type FileEditor, hasExtension, Unholdable } from "./file-format";
import { isBranching } from "./plurals";
import {
  applyEdits,
  type Edit,
  escapeUnits,
  failAt,
  indentBefore,
  newlineOf,
  removeWithItsLine,
  standsRightAbove,
} from "./text-edits";
import type { Entry } from "./types";

type Span = { start: number; end: number };
type Token = Span & { text: string };
type Unit = Span & { value: Token | null; keyEnd: number; comment: Span | null };

const COMMENT_OR_SPACE = /\s+|\/\/[^\r\n]*|\/\*[\s\S]*?\*\//y;
const BARE_WORD = /(?:[\w$:.-]|\/(?![/*]))+/y;
const ESCAPE = /\\(?:([0-7]{1,3})|[Uu]([0-9a-fA-F]{1,4})|([\s\S]))/g;
const SIMPLE_ESCAPES: Record<string, string> = {
  a: "\x07",
  b: "\b",
  f: "\f",
  n: "\n",
  r: "\r",
  t: "\t",
  v: "\v",
};
const NO_COMMENT = /^No comment provided by engineer\.?$/;

const decode = (raw: string) =>
  raw.replace(ESCAPE, (_, octal?: string, hex?: string, character?: string) => {
    if (octal !== undefined) return String.fromCharCode(Number.parseInt(octal, 8));
    if (hex !== undefined) return String.fromCharCode(Number.parseInt(hex, 16));
    return SIMPLE_ESCAPES[character ?? ""] ?? character ?? "";
  });

const encode = (text: string) =>
  `"${text
    .replace(/["\\]/g, "\\$&")
    .replaceAll("\n", "\\n")
    .replaceAll("\r", "\\r")
    .replaceAll("\t", "\\t")
    .replace(/[\p{Cc}\p{Surrogate}]/gu, escapeUnits("\\U"))}"`;

function readUnits(source: string): Map<string, Unit> {
  if (/^\uFEFF?\s*(?:<\?xml|<!DOCTYPE|<plist|bplist)/.test(source)) {
    failAt(
      source,
      0,
      'this is a property list. A .strings file holds lines such as "key" = "text";',
    );
  }
  const units = new Map<string, Unit>();
  let at = source.startsWith("\uFEFF") ? 1 : 0;
  let comment: Span | null = null;

  const skip = () => {
    for (;;) {
      if (source.startsWith("/*", at) && source.indexOf("*/", at + 2) < 0) {
        failAt(source, at, "this comment is never closed.");
      }
      COMMENT_OR_SPACE.lastIndex = at;
      const found = COMMENT_OR_SPACE.exec(source)?.[0];
      if (found === undefined) return;
      if (found.startsWith("/")) comment = { start: at, end: at + found.length };
      at += found.length;
    }
  };
  const readQuoted = (quote: string): Token => {
    const start = at;
    at++;
    while (at < source.length && source.charAt(at) !== quote) {
      at += source.charAt(at) === "\\" ? 2 : 1;
    }
    if (at >= source.length) failAt(source, start, "this text is never closed with a quote.");
    at++;
    return { start, end: at, text: decode(source.slice(start + 1, at - 1)) };
  };
  const readToken = (what: string): Token => {
    const quote = source.charAt(at);
    if (quote === '"' || quote === "'") return readQuoted(quote);
    BARE_WORD.lastIndex = at;
    const word = BARE_WORD.exec(source)?.[0];
    if (word === undefined) failAt(source, at, `expected ${what}.`);
    const start = at;
    at += word.length;
    return { start, end: at, text: word };
  };

  for (;;) {
    comment = null;
    skip();
    if (at >= source.length) return units;
    const above: Span | null = comment;
    const key = readToken("a key in quotes");
    skip();
    let value: Token | null = null;
    if (source.charAt(at) === "=") {
      at++;
      skip();
      value = readToken("a text in quotes");
      skip();
    }
    if (source.charAt(at) !== ";")
      failAt(source, at, `expected ; after the text of "${key.text}".`);
    at++;
    if (units.has(key.text)) {
      failAt(source, key.start, `the key "${key.text}" appears more than once. Keep one of them.`);
    }
    units.set(key.text, { start: key.start, end: at, keyEnd: key.end, value, comment: above });
  }
}

function ownComment(source: string, unit: Unit): Span | null {
  const { comment } = unit;
  if (comment === null || indentBefore(source, comment.start) === null) return null;
  return standsRightAbove(source, comment.end, unit.start) ? comment : null;
}

function contextOf(source: string, unit: Unit): string | undefined {
  const comment = ownComment(source, unit);
  if (comment === null) return undefined;
  const text = source
    .slice(comment.start, comment.end)
    .replace(/^\/[/*]\s*|\s*\*\/$/g, "")
    .trim();
  return text === "" || NO_COMMENT.test(text) ? undefined : text;
}

function openStrings(source: string): FileEditor<string> {
  const units = readUnits(source);
  const newline = newlineOf(source);
  const entries = [...units].map(([name, unit]): Entry => {
    const context = contextOf(source, unit);
    const text = unit.value?.text ?? name;
    return { name, text, ...(context === undefined ? {} : { context }) };
  });
  const texts = new Map(entries.map((entry) => [entry.name, entry.text]));
  const edits: Edit[] = [];
  let added = "";

  return {
    entries,
    losses: [],
    has: (name) => units.has(name),
    set(name, text) {
      const unit = units.get(name);
      if (unit === undefined) return undefined;
      if (isBranching(text) && !isBranching(texts.get(name) ?? "")) {
        throw new Unholdable("is a plural or a select, and a .strings file has one text for a key");
      }
      const { value, keyEnd } = unit;
      edits.push(
        value === null
          ? { start: keyEnd, end: keyEnd, text: ` = ${encode(text)}` }
          : { start: value.start, end: value.end, text: encode(text) },
      );
      return undefined;
    },
    add({ name, text, context }) {
      if (isBranching(text)) {
        throw new Unholdable("is a plural or a select, which belongs in a .stringsdict file");
      }
      const note = context?.trim().replaceAll("*/", "* /").replaceAll("\n", newline);
      const comment = note === undefined ? "" : `/* ${note} */${newline}`;
      added += `${comment}${encode(name)} = ${encode(text)};${newline}`;
      return undefined;
    },
    remove(name) {
      const unit = units.get(name);
      if (unit === undefined) return;
      const comment = ownComment(source, unit);
      if (comment !== null) edits.push(removeWithItsLine(source, comment.start, comment.end));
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

export const iosStrings = defineTextFormat({
  id: "ios-strings",
  extension: "strings",
  keepsContext: true,
  escapesSurrogates: true,
  detect(source, filename) {
    if (hasExtension(filename, "strings")) return true;
    return /^\s*(?:\/[/*]|"[^"\n]*"\s*=\s*")/.test(source) && readUnits(source).size > 0;
  },
  blank: () => "",
  open: openStrings,
});
