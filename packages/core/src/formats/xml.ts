import { Unholdable } from "./file-format";
import {
  type Edit,
  failAt,
  indentBefore,
  insertLinesBefore,
  lineIndentAt,
  newlineOf,
  removeWithItsLine,
  standsRightAbove,
} from "./text-edits";

const MAX_DEPTH = 100;
const MAX_ELEMENTS = 300_000;

export type XmlAttribute = { value: string; start: number; end: number };

export type XmlText = { kind: "text"; text: string; isCdata: boolean; start: number; end: number };

export type XmlComment = { kind: "comment"; text: string; start: number; end: number };

export type XmlElement = {
  kind: "element";
  name: string;
  attributes: ReadonlyMap<string, XmlAttribute>;
  children: XmlNode[];
  start: number;
  end: number;
  contentStart: number;
  contentEnd: number;
  isSelfClosing: boolean;
};

export type XmlNode = XmlElement | XmlText | XmlComment;

const APPLE_PLIST_DOCTYPE =
  /<!DOCTYPE\s+plist\s+PUBLIC\s+"-\/\/Apple(?: Computer)?\/\/DTD PLIST 1\.0\/\/EN"\s+"https?:\/\/www\.apple\.com\/DTDs\/PropertyList-1\.0\.dtd"\s*>/y;
const NAME = /[\p{L}_:][\p{L}\p{M}\p{N}_:.·-]*/uy;
const SPACE = /[ \t\r\n]*/y;
const ENTITY_OR_BREAK = /&(?:#(\d{1,7})|#x([0-9a-fA-F]{1,6})|(\w+));|&|\r\n?/g;
const NAMED_ENTITIES = new Map([
  ["amp", "&"],
  ["lt", "<"],
  ["gt", ">"],
  ["quot", '"'],
  ["apos", "'"],
]);

const isAllowedCode = (code: number) =>
  code === 0x9 ||
  code === 0xa ||
  code === 0xd ||
  (code >= 0x20 && code <= 0xd7ff) ||
  (code >= 0xe000 && code <= 0xfffd) ||
  (code >= 0x10000 && code <= 0x10ffff);

function forbiddenCharacterAt(text: string): number {
  for (let at = 0; at < text.length; at++) {
    const code = text.charCodeAt(at);
    if (code < 0x20 && code !== 0x9 && code !== 0xa && code !== 0xd) return at;
    if (code === 0xfffe || code === 0xffff) return at;
  }
  return -1;
}

export function readXml(source: string, allowsPlistDoctype = false): XmlElement {
  const roots: XmlElement[] = [];
  const open: XmlElement[] = [];
  let elements = 0;
  let at = source.startsWith("\uFEFF") ? 1 : 0;

  const forbidden = forbiddenCharacterAt(source);
  if (forbidden >= 0) failAt(source, forbidden, "XML does not allow this control character.");

  const match = (pattern: RegExp): string => {
    pattern.lastIndex = at;
    const found = pattern.exec(source)?.[0] ?? "";
    at += found.length;
    return found;
  };
  const skipUntil = (ending: string, what: string): number => {
    const end = source.indexOf(ending, at);
    if (end < 0) failAt(source, at, `this ${what} is never closed.`);
    at = end + ending.length;
    return end;
  };
  const decode = (raw: string, from: number): string =>
    raw.replace(
      ENTITY_OR_BREAK,
      (
        found,
        decimal: string | undefined,
        hex: string | undefined,
        name: string | undefined,
        offset: number,
      ) => {
        if (found.startsWith("\r")) return "\n";
        const place = from + offset;
        if (found === "&") return failAt(source, place, "a plain & must be written as &amp;.");
        if (name !== undefined) {
          const character = NAMED_ENTITIES.get(name);
          return character ?? failAt(source, place, `${found} is not an entity that XML knows.`);
        }
        const code =
          decimal === undefined ? Number.parseInt(hex ?? "0", 16) : Number.parseInt(decimal, 10);
        if (!isAllowedCode(code)) {
          failAt(source, place, `${found} is a character that XML does not allow.`);
        }
        return String.fromCodePoint(code);
      },
    );
  const append = (node: XmlNode) => {
    const parent = open.at(-1);
    if (parent !== undefined) parent.children.push(node);
    else if (node.kind === "element") roots.push(node);
    else if (node.kind === "text" && node.text.trim() !== "") {
      failAt(source, node.start, "there is text outside the root element.");
    }
  };

  const readAttributes = (): Map<string, XmlAttribute> => {
    const attributes = new Map<string, XmlAttribute>();
    for (;;) {
      const space = match(SPACE);
      if (at >= source.length) failAt(source, at, "this tag is never closed.");
      if (source.charAt(at) === ">" || source.startsWith("/>", at)) return attributes;
      const nameStart = at;
      const name = match(NAME);
      if (name === "" || space === "")
        failAt(source, at, "expected an attribute or the end of the tag.");
      if (attributes.has(name)) failAt(source, nameStart, `the attribute ${name} stands twice.`);
      match(SPACE);
      if (source.charAt(at) !== "=") failAt(source, at, `expected = after the attribute ${name}.`);
      at++;
      match(SPACE);
      const quote = source.charAt(at);
      if (quote !== '"' && quote !== "'") {
        failAt(source, at, `the value of the attribute ${name} must be in quotes.`);
      }
      at++;
      const start = at;
      const end = skipUntil(quote, "attribute");
      const raw = source.slice(start, end);
      if (raw.includes("<")) failAt(source, start + raw.indexOf("<"), "< must be written as &lt;.");
      const plain = raw.replace(/\r\n|[\t\r\n]/g, " ");
      attributes.set(name, { value: decode(plain, start), start, end });
    }
  };

  const readClosingTag = () => {
    const start = at;
    at += 2;
    const name = match(NAME);
    match(SPACE);
    const element = open.pop();
    if (element === undefined || element.name !== name || source.charAt(at) !== ">") {
      failAt(
        source,
        start,
        element === undefined
          ? `</${name}> closes nothing.`
          : `expected </${element.name}> but found </${name}.`,
      );
    }
    at++;
    element.contentEnd = start;
    element.end = at;
  };

  const readOpeningTag = () => {
    const start = at;
    at++;
    const name = match(NAME);
    if (name === "") failAt(source, start, "a plain < must be written as &lt;.");
    if (++elements > MAX_ELEMENTS)
      failAt(source, start, "the file holds too many elements. Split it.");
    if (open.length >= MAX_DEPTH) {
      failAt(source, start, `the file nests more than ${MAX_DEPTH} elements deep.`);
    }
    const attributes = readAttributes();
    const isSelfClosing = source.charAt(at) === "/";
    at += isSelfClosing ? 2 : 1;
    const element: XmlElement = {
      kind: "element",
      name,
      attributes,
      children: [],
      start,
      end: at,
      contentStart: at,
      contentEnd: at,
      isSelfClosing,
    };
    append(element);
    if (!isSelfClosing) open.push(element);
  };

  const readDeclaration = () => {
    APPLE_PLIST_DOCTYPE.lastIndex = at;
    const isPlist = source.startsWith("<!DOCTYPE", at) && APPLE_PLIST_DOCTYPE.test(source);
    if (isPlist && allowsPlistDoctype && roots.length === 0 && open.length === 0) {
      at = APPLE_PLIST_DOCTYPE.lastIndex;
      return;
    }
    failAt(
      source,
      at,
      "the file has a DOCTYPE or an entity declaration, which is refused because it can make a small file expand without limit. Delete it and import again.",
    );
  };

  while (at < source.length) {
    const start = at;
    if (source.charAt(at) !== "<") {
      const next = source.indexOf("<", at);
      at = next < 0 ? source.length : next;
      const raw = source.slice(start, at);
      append({ kind: "text", text: decode(raw, start), isCdata: false, start, end: at });
    } else if (source.startsWith("<!--", at)) {
      at += 4;
      const end = skipUntil("-->", "comment");
      append({ kind: "comment", text: source.slice(start + 4, end), start, end: at });
    } else if (source.startsWith("<![CDATA[", at)) {
      at += 9;
      const end = skipUntil("]]>", "CDATA section");
      const text = source.slice(start + 9, end).replace(/\r\n?/g, "\n");
      append({ kind: "text", text, isCdata: true, start, end: at });
    } else if (source.startsWith("<?", at)) {
      skipUntil("?>", "instruction");
    } else if (source.startsWith("<!", at)) {
      readDeclaration();
    } else if (source.startsWith("</", at)) {
      readClosingTag();
    } else {
      readOpeningTag();
    }
  }
  const unclosed = open.at(-1);
  if (unclosed !== undefined) failAt(source, unclosed.start, `<${unclosed.name}> is never closed.`);
  const [root, another] = roots;
  if (root === undefined) return failAt(source, 0, "the file has no XML element.");
  if (another !== undefined)
    failAt(source, another.start, "the file has more than one root element.");
  return root;
}

export const childElements = (element: XmlElement, name?: string): XmlElement[] =>
  element.children.flatMap((child) =>
    child.kind === "element" && (name === undefined || child.name === name) ? [child] : [],
  );

export const firstElement = (element: XmlElement, name: string): XmlElement | undefined =>
  childElements(element, name)[0];

export const attributeOf = (element: XmlElement, name: string): string | undefined =>
  element.attributes.get(name)?.value;

export const textContent = (element: XmlElement): string =>
  element.children
    .map((child) => {
      if (child.kind === "text") return child.text;
      return child.kind === "element" ? textContent(child) : "";
    })
    .join("");

export const isPlainContent = (element: XmlElement) => childElements(element).length === 0;

function refuseForbidden(text: string): void {
  const at = forbiddenCharacterAt(text);
  if (at < 0) return;
  const code = text.charCodeAt(at).toString(16).toUpperCase().padStart(4, "0");
  throw new Unholdable(`has the character U+${code}, which XML has no place for`);
}

export function escapeXml(text: string, newline: string): string {
  refuseForbidden(text);
  return text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll("\r", "&#13;")
    .replaceAll("\n", newline);
}

export function escapeXmlAttribute(text: string): string {
  return escapeXml(text, "&#10;").replaceAll('"', "&quot;").replaceAll("\t", "&#9;");
}

function placeAmong(children: readonly XmlNode[], element: XmlElement): number {
  let low = 0;
  let high = children.length;
  while (low < high) {
    const middle = (low + high) >> 1;
    if ((children[middle]?.start ?? 0) < element.start) low = middle + 1;
    else high = middle;
  }
  return low;
}

export function commentAbove(
  source: string,
  parent: XmlElement,
  element: XmlElement,
): XmlComment | null {
  const index = placeAmong(parent.children, element);
  const before = parent.children
    .slice(Math.max(0, index - 2), index)
    .findLast((child) => child.kind !== "text");
  if (before?.kind !== "comment" || indentBefore(source, before.start) === null) return null;
  return standsRightAbove(source, before.end, element.start) ? before : null;
}

export const commentText = (comment: XmlComment | null): string | undefined => {
  const text = comment?.text
    .trim()
    .split(/\s*(?:\r\n|\r|\n)\s*/)
    .join("\n");
  return text === undefined || text === "" ? undefined : text;
};

export function writeComment(text: string, newline: string, indent: string): string {
  refuseForbidden(text);
  const safe = text
    .trim()
    .replace(/-(?=-)/g, "- ")
    .replace(/-$/, "- ");
  return `<!-- ${safe.replaceAll("\n", `${newline}${indent}     `)} -->`;
}

export function setContentEdit(source: string, element: XmlElement, content: string): Edit {
  if (!element.isSelfClosing) {
    return { start: element.contentStart, end: element.contentEnd, text: content };
  }
  const tag = source.slice(element.start, element.end - 2).trimEnd();
  const start = element.start + tag.length;
  return { start, end: element.end, text: `>${content}</${element.name}>` };
}

export function indentInside(source: string, parent: XmlElement, unit: string): string {
  const [first] = childElements(parent);
  const own = first === undefined ? null : indentBefore(source, first.start);
  return own ?? lineIndentAt(source, parent.start) + unit;
}

export function indentUnit(source: string, root: XmlElement): string {
  const [first] = childElements(root);
  const indent = first === undefined ? null : indentBefore(source, first.start);
  return indent === null || indent === "" ? "  " : indent;
}

export function appendEdits(
  source: string,
  parent: XmlElement,
  blocks: readonly string[],
  indent: string,
): Edit[] {
  if (blocks.length === 0) return [];
  const newline = newlineOf(source);
  if (parent.isSelfClosing || parent.contentStart === parent.contentEnd) {
    const lines = blocks.map((block) => newline + indent + block).join("");
    return [setContentEdit(source, parent, lines + newline + lineIndentAt(source, parent.start))];
  }
  return blocks.map((block) => insertLinesBefore(source, parent.contentEnd, block, indent));
}

export function removalEdits(
  source: string,
  element: XmlElement,
  comment: XmlComment | null,
): Edit[] {
  const edit = removeWithItsLine(source, element.start, element.end);
  return comment === null ? [edit] : [removeWithItsLine(source, comment.start, comment.end), edit];
}
