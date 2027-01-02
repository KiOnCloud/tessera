export type Value = string | number | bigint | boolean | Date | null | undefined;

type Shape = "value" | "number" | "date" | "time";
type Chooser = "plural" | "selectordinal" | "select";
export type Placeholder = { is: Shape; name: string; style: string };
export type Choice = { is: Chooser; name: string; offset: number; cases: Map<string, Message> };
export type Part = string | { is: "count" } | Placeholder | Choice;
export type Message = readonly Part[];

const SPACE = /\s*/y;
const NAME = /[^\s{},'#]+/y;
const KIND = /,\s*(\w+)\s*/y;
const STYLE = /,([^{}]*)/y;
const OFFSET = /\s*offset:\s*(\d+)/y;
const CASE = /\s*([^\s{},]+)\s*\{/y;
const QUOTED = /'([{}](?:[^']|'')*)(?:'|$)/y;
const QUOTED_WITH_COUNT = /'([{}#](?:[^']|'')*)(?:'|$)/y;
const SHAPES: readonly string[] = ["number", "date", "time"];
const CHOOSERS: readonly string[] = ["plural", "selectordinal", "select"];
const OTHER = "other";

class Unreadable extends Error {}

const isShape = (kind: string): kind is Shape => SHAPES.includes(kind);
const isChooser = (kind: string): kind is Chooser => CHOOSERS.includes(kind);
export const isChoice = (part: Part): part is Choice =>
  typeof part !== "string" && isChooser(part.is);

class Reader {
  private at = 0;
  private readonly text: string;

  constructor(text: string) {
    this.text = text;
  }

  whole(): Message {
    return this.message(false, true);
  }

  private take(pattern: RegExp): RegExpExecArray | null {
    pattern.lastIndex = this.at;
    const found = pattern.exec(this.text);
    if (found !== null) this.at = pattern.lastIndex;
    return found;
  }

  private need(sign: string): void {
    this.take(SPACE);
    if (this.text[this.at] !== sign) throw new Unreadable();
    this.at += 1;
  }

  private quote(counts: boolean): string | null {
    if (this.text.startsWith("''", this.at)) {
      this.at += 2;
      return "'";
    }
    const found = this.take(counts ? QUOTED_WITH_COUNT : QUOTED);
    return found?.[1]?.replaceAll("''", "'") ?? null;
  }

  private message(counts: boolean, isWhole = false): Message {
    const parts: Part[] = [];
    let plain = "";
    const add = (part: Part) => {
      if (plain !== "") parts.push(plain);
      plain = "";
      parts.push(part);
    };
    while (this.at < this.text.length && (isWhole || this.text[this.at] !== "}")) {
      const sign = this.text[this.at] ?? "";
      const quoted = sign === "'" ? this.quote(counts) : null;
      if (quoted !== null) plain += quoted;
      else if (sign === "{") add(this.argument(counts));
      else {
        this.at += 1;
        if (counts && sign === "#") add({ is: "count" });
        else plain += sign;
      }
    }
    if (plain !== "") parts.push(plain);
    return parts;
  }

  private argument(counts: boolean): Part {
    this.need("{");
    this.take(SPACE);
    const name = this.take(NAME)?.[0];
    if (name === undefined) throw new Unreadable();
    this.take(SPACE);
    const kind = this.take(KIND)?.[1] ?? "value";
    if (isChooser(kind)) return this.choice(name, kind, counts);
    const style = this.take(STYLE)?.[1]?.trim() ?? "";
    this.need("}");
    return { is: isShape(kind) ? kind : "value", name, style };
  }

  private choice(name: string, is: Chooser, counts: boolean): Choice {
    this.need(",");
    const offset = is === "select" ? 0 : Number(this.take(OFFSET)?.[1] ?? 0);
    const cases = new Map<string, Message>();
    for (let label = this.take(CASE); label !== null; label = this.take(CASE)) {
      cases.set(label[1] ?? OTHER, this.message(counts || is !== "select"));
      this.need("}");
    }
    this.need("}");
    if (!cases.has(OTHER)) throw new Unreadable();
    return { is, name, offset, cases };
  }
}

const read = new Map<string, Message | null>();

export function parseMessage(text: string): Message | null {
  const known = read.get(text);
  if (known !== undefined) return known;
  let message: Message | null = null;
  try {
    message = new Reader(text).whole();
  } catch (error) {
    if (!(error instanceof Unreadable || error instanceof RangeError)) throw error;
  }
  read.set(text, message);
  return message;
}
