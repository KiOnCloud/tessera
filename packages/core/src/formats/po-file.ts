import { failAt } from "./text-edits";

export type PoLiteral = { text: string; start: number; end: number; isWrapped: boolean };

export type PoUnit = {
  start: number;
  end: number;
  context: PoLiteral | undefined;
  id: PoLiteral;
  plural: PoLiteral | undefined;
  forms: Map<number, PoLiteral>;
  fuzzyLine: { start: number; end: number } | undefined;
  isPython: boolean;
  notes: string[];
};

type Comments = Pick<PoUnit, "fuzzyLine" | "isPython" | "notes"> & { start: number | undefined };
type Draft = Omit<PoUnit, "id"> & { id: PoLiteral | undefined };

export const CONTEXT_END = "\u2404";

const KEYWORD = /(msgctxt|msgid_plural|msgid|msgstr(?:\[(\d{1,2})\])?|domain)[ \t]*(?=")/y;
const QUOTED = /"(?:[^"\\]|\\[\s\S])*"/y;
const ESCAPE = /\\(?:([0-7]{1,3})|x([0-9a-fA-F]{1,2})|([\s\S]))/g;
const NAMED_ESCAPES: Record<string, string> = {
  a: "\x07",
  b: "\b",
  f: "\f",
  n: "\n",
  r: "\r",
  t: "\t",
  v: "\v",
};

const decode = (raw: string) =>
  raw.replace(ESCAPE, (_, octal?: string, hex?: string, character?: string) => {
    if (octal !== undefined) return String.fromCharCode(Number.parseInt(octal, 8) & 0xff);
    if (hex !== undefined) return String.fromCharCode(Number.parseInt(hex, 16));
    return NAMED_ESCAPES[character ?? ""] ?? character ?? "";
  });

const escapeControl = (character: string) =>
  character.charCodeAt(0) < 0x80
    ? `\\${character.charCodeAt(0).toString(8).padStart(3, "0")}`
    : character;

export const quotePo = (text: string) =>
  `"${text
    .replace(/["\\]/g, "\\$&")
    .replaceAll("\n", "\\n")
    .replaceAll("\r", "\\r")
    .replaceAll("\t", "\\t")
    .replace(/\p{Cc}/gu, escapeControl)}"`;

const noComments = (): Comments => ({
  start: undefined,
  fuzzyLine: undefined,
  isPython: false,
  notes: [],
});

export const flagsOf = (line: string) =>
  line
    .trim()
    .slice(2)
    .split(",")
    .map((flag) => flag.trim())
    .filter((flag) => flag !== "");

export const nameOf = ({ context, id }: Pick<PoUnit, "context" | "id">) =>
  context === undefined ? id.text : `${context.text}${CONTEXT_END}${id.text}`;

class PoReader {
  readonly units: PoUnit[] = [];
  private comments = noComments();
  private draft: Draft | null = null;
  private literal: PoLiteral | null = null;

  constructor(private readonly source: string) {}

  finish(): void {
    const { draft } = this;
    if (draft === null) return;
    const { id } = draft;
    if (id === undefined) failAt(this.source, draft.start, "this entry has no msgid.");
    this.units.push({ ...draft, id });
    this.draft = null;
  }

  readComment(line: string, start: number, end: number): void {
    this.literal = null;
    this.finish();
    if (line.startsWith("#~")) {
      this.comments = noComments();
      return;
    }
    const { comments } = this;
    comments.start ??= start;
    if (line.startsWith("#.")) comments.notes.push(line.slice(2).trim());
    if (!line.startsWith("#,")) return;
    const flags = flagsOf(line);
    if (flags.includes("fuzzy")) comments.fuzzyLine = { start, end };
    if (flags.includes("python-format")) comments.isPython = true;
  }

  readText(start: number): number {
    const { source } = this;
    if (source.charAt(start) === '"') return this.continueLiteral(start);
    KEYWORD.lastIndex = start;
    const [found, keyword, index] = KEYWORD.exec(source) ?? [];
    if (found === undefined || keyword === undefined) {
      return failAt(source, start, 'expected msgid, msgstr, a comment or a text in "quotes".');
    }
    const read = this.readQuoted(start + found.length);
    if (keyword !== "domain") this.place(keyword, Number(index ?? 0), start, read);
    return read.end;
  }

  private readQuoted(start: number): PoLiteral {
    QUOTED.lastIndex = start;
    const quoted = QUOTED.exec(this.source)?.[0];
    if (quoted === undefined || /[\r\n]/.test(quoted)) {
      return failAt(this.source, start, 'this text is never closed with a " on its line.');
    }
    const end = start + quoted.length;
    return { text: decode(quoted.slice(1, -1)), start, end, isWrapped: false };
  }

  private continueLiteral(start: number): number {
    const more = this.readQuoted(start);
    const { literal, draft } = this;
    if (literal === null || draft === null) {
      return failAt(this.source, start, "this text belongs to no msgid and no msgstr.");
    }
    literal.text += more.text;
    literal.end = more.end;
    literal.isWrapped = true;
    draft.end = more.end;
    return more.end;
  }

  private openUnit(start: number): Draft {
    this.finish();
    const { comments } = this;
    this.comments = noComments();
    return {
      ...comments,
      start: comments.start ?? start,
      end: start,
      context: undefined,
      id: undefined,
      plural: undefined,
      forms: new Map(),
    };
  }

  private place(keyword: string, index: number, start: number, read: PoLiteral): void {
    const startsUnit =
      keyword === "msgctxt" ||
      (keyword === "msgid" && (this.draft === null || this.draft.id !== undefined));
    const unit = startsUnit ? this.openUnit(start) : this.draft;
    if (unit === null) failAt(this.source, start, `${keyword} must stand below its msgid.`);
    this.draft = unit;
    this.literal = read;
    unit.end = read.end;
    if (keyword === "msgctxt") unit.context = read;
    else if (keyword === "msgid") unit.id = read;
    else if (keyword === "msgid_plural") unit.plural = read;
    else unit.forms.set(index, read);
  }
}

export function readPoFile(source: string): PoUnit[] {
  const reader = new PoReader(source);
  let at = source.startsWith("\uFEFF") ? 1 : 0;
  while (at < source.length) {
    const lineBreak = source.indexOf("\n", at);
    const end = lineBreak < 0 ? source.length : lineBreak + 1;
    const line = source.slice(at, end);
    const start = at + line.length - line.trimStart().length;
    if (source.charAt(start) === "#") {
      reader.readComment(line.trim(), at, end);
    } else if (line.trim() !== "") {
      const after = reader.readText(start);
      const rest = source.slice(after, end);
      if (rest.trim() !== "") {
        failAt(source, after + rest.length - rest.trimStart().length, "nothing may follow a text.");
      }
    }
    at = end;
  }
  reader.finish();
  return reader.units;
}
