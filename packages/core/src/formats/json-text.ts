import { FormatError } from "./types";

export type JsonNode =
  | { type: "string"; value: string }
  | { type: "object"; members: JsonMember[] }
  | { type: "array"; items: JsonNode[] }
  | { type: "literal"; raw: string };

export type JsonMember = [name: string, value: JsonNode];

type Span = { start: number; end: number };

export type LocatedJsonMember = Span & { name: string; nameEnd: number; value: LocatedJson };

export type LocatedJson = Span &
  (
    | { type: "string"; value: string }
    | { type: "object"; members: LocatedJsonMember[] }
    | { type: "array"; items: LocatedJson[] }
    | { type: "literal"; raw: string }
  );

export type TextStyle = {
  indent: string;
  newline: "\n" | "\r\n";
  finalNewline: boolean;
  bom: boolean;
};

const BOM = "\uFEFF";
const MAX_DEPTH = 64;
const QUOTE = 0x22;
const BACKSLASH = 0x5c;
const literal = /-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?|true|false|null/y;
const simpleEscapes: Record<string, string> = {
  '"': '"',
  "\\": "\\",
  "/": "/",
  b: "\b",
  f: "\f",
  n: "\n",
  r: "\r",
  t: "\t",
};

export const textNode = (value: string): JsonNode => ({ type: "string", value });

export function readLocatedJson(text: string): LocatedJson {
  let at = text.startsWith(BOM) ? 1 : 0;

  const fail = (message: string): never => {
    const before = text.slice(0, at);
    const line = before.split("\n").length;
    const column = at - before.lastIndexOf("\n");
    throw new FormatError(`Line ${line}, column ${column}: ${message}`);
  };
  const found = () => (at >= text.length ? "the end of the file" : JSON.stringify(text[at]));
  const skipSpace = () => {
    while (at < text.length && " \t\n\r".includes(text.charAt(at))) at++;
  };

  const readEscape = (): string => {
    const kind = text.charAt(at + 1);
    const simple = simpleEscapes[kind];
    if (simple !== undefined) {
      at += 2;
      return simple;
    }
    const hex = text.slice(at + 2, at + 6);
    if (kind !== "u" || !/^[0-9a-fA-F]{4}$/.test(hex)) {
      return fail(`\\${kind} is not an escape that JSON knows.`);
    }
    at += 6;
    return String.fromCharCode(Number.parseInt(hex, 16));
  };

  const readString = (): string => {
    const start = at;
    at++;
    let value = "";
    let plainFrom = at;
    for (;;) {
      if (at >= text.length) {
        at = start;
        return fail("this text is never closed with a quote.");
      }
      const code = text.charCodeAt(at);
      if (code === QUOTE) {
        value += text.slice(plainFrom, at);
        at++;
        return value;
      }
      if (code < 0x20) {
        return fail("a line break inside text must be written as \\n.");
      }
      if (code === BACKSLASH) {
        value += text.slice(plainFrom, at) + readEscape();
        plainFrom = at;
      } else {
        at++;
      }
    }
  };

  const readObject = (depth: number): LocatedJson => {
    const start = at;
    const members: LocatedJsonMember[] = [];
    at++;
    skipSpace();
    if (text.charAt(at) === "}") {
      at++;
      return { type: "object", members, start, end: at };
    }
    for (;;) {
      skipSpace();
      if (text.charAt(at) !== '"') fail(`expected a key in quotes but found ${found()}.`);
      const nameStart = at;
      const name = readString();
      const nameEnd = at;
      skipSpace();
      if (text.charAt(at) !== ":")
        fail(`expected ":" after the key "${name}" but found ${found()}.`);
      at++;
      const value = readValue(depth + 1);
      members.push({ name, value, start: nameStart, nameEnd, end: value.end });
      skipSpace();
      const next = text.charAt(at);
      at++;
      if (next === "}") return { type: "object", members, start, end: at };
      if (next !== ",") {
        at--;
        fail(`expected "," or "}" but found ${found()}.`);
      }
    }
  };

  const readArray = (depth: number): LocatedJson => {
    const start = at;
    const items: LocatedJson[] = [];
    at++;
    skipSpace();
    if (text.charAt(at) === "]") {
      at++;
      return { type: "array", items, start, end: at };
    }
    for (;;) {
      items.push(readValue(depth + 1));
      skipSpace();
      const next = text.charAt(at);
      at++;
      if (next === "]") return { type: "array", items, start, end: at };
      if (next !== ",") {
        at--;
        fail(`expected "," or "]" but found ${found()}.`);
      }
    }
  };

  function readValue(depth: number): LocatedJson {
    if (depth > MAX_DEPTH) fail(`the file nests more than ${MAX_DEPTH} levels deep.`);
    skipSpace();
    const first = text.charAt(at);
    if (first === "{") return readObject(depth);
    if (first === "[") return readArray(depth);
    const start = at;
    if (first === '"') return { type: "string", value: readString(), start, end: at };
    literal.lastIndex = at;
    const raw = literal.exec(text)?.[0];
    if (raw === undefined) return fail(`expected a value but found ${found()}.`);
    at += raw.length;
    return { type: "literal", raw, start, end: at };
  }

  const root = readValue(0);
  skipSpace();
  if (at < text.length) fail(`expected the end of the file but found ${found()}.`);
  return root;
}

function withoutPlaces(node: LocatedJson): JsonNode {
  if (node.type === "string") return textNode(node.value);
  if (node.type === "literal") return { type: "literal", raw: node.raw };
  if (node.type === "array") return { type: "array", items: node.items.map(withoutPlaces) };
  return {
    type: "object",
    members: node.members.map(({ name, value }): JsonMember => [name, withoutPlaces(value)]),
  };
}

export const readJson = (text: string): JsonNode => withoutPlaces(readLocatedJson(text));

export function readObject(text: string): JsonMember[] {
  const root = readJson(text);
  if (root.type !== "object") {
    throw new FormatError("The file must be one JSON object with the keys inside it.");
  }
  return root.members;
}

export function tryReadObject(text: string): JsonMember[] | null {
  try {
    return readObject(text);
  } catch {
    return null;
  }
}

export function readStyle(text: string): TextStyle {
  return {
    indent: /^\uFEFF?\s*\{\r?\n([ \t]+)"/.exec(text)?.[1] ?? "",
    newline: text.includes("\r\n") ? "\r\n" : "\n",
    finalNewline: text.endsWith("\n"),
    bom: text.startsWith(BOM),
  };
}

export function writeJson(members: readonly JsonMember[], style: TextStyle): string {
  const pretty = style.indent !== "";

  const wrap = (open: string, close: string, parts: string[], depth: number): string => {
    if (parts.length === 0) return open + close;
    if (!pretty) return open + parts.join(",") + close;
    const inner = style.newline + style.indent.repeat(depth + 1);
    const outer = style.newline + style.indent.repeat(depth);
    return open + inner + parts.join(`,${inner}`) + outer + close;
  };
  const writeMembers = (list: readonly JsonMember[], depth: number): string =>
    wrap(
      "{",
      "}",
      list.map(
        ([name, value]) => `${JSON.stringify(name)}:${pretty ? " " : ""}${write(value, depth + 1)}`,
      ),
      depth,
    );
  function write(node: JsonNode, depth: number): string {
    if (node.type === "string") return JSON.stringify(node.value);
    if (node.type === "literal") return node.raw;
    if (node.type === "object") return writeMembers(node.members, depth);
    return wrap(
      "[",
      "]",
      node.items.map((item) => write(item, depth + 1)),
      depth,
    );
  }

  return (
    (style.bom ? BOM : "") + writeMembers(members, 0) + (style.finalNewline ? style.newline : "")
  );
}
