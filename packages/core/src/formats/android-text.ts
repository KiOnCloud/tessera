import { escapeUnits } from "./text-edits";
import { escapeXml, readXml, type XmlElement } from "./xml";

type Segment = { tag: string } | { text: string };

const WHITE_SPACE = " \t\n\v\f\r";
const TAG = /<\/?[A-Za-z_][\w.-]*(?:\s[^<>]*)?\/?>/g;
const STARTS_TAG = "(?=[A-Za-z/!?])";
const PLAIN_TAG_START = new RegExp(`<${STARTS_TAG}`, "g");
const ESCAPED_TAG_START = new RegExp(`&((?:amp;)*)lt;${STARTS_TAG}`, "g");
const PIECE = /\\u([0-9a-fA-F]{4})|\\([\s\S])|\\$|"|[ \t\n\v\f\r]+|[^\\" \t\n\v\f\r]+/g;

const isMarker = (element: XmlElement) => element.name.includes(":");

export const hasMarkers = (element: XmlElement): boolean =>
  element.children.some(
    (child) => child.kind === "element" && (isMarker(child) || hasMarkers(child)),
  );

function segmentsOf(source: string, element: XmlElement): Segment[] {
  return element.children.flatMap((child): Segment[] => {
    if (child.kind === "comment") return [];
    if (child.kind === "text") return [{ text: child.text }];
    const inner = segmentsOf(source, child);
    if (isMarker(child)) return inner;
    const opening = { tag: source.slice(child.start, child.contentStart) };
    return child.isSelfClosing
      ? [opening]
      : [opening, ...inner, { tag: source.slice(child.contentEnd, child.end) }];
  });
}

function joinSegments(segments: readonly Segment[]): Segment[] {
  const joined: Segment[] = [];
  for (const segment of segments) {
    const last = joined.at(-1);
    if ("text" in segment && last !== undefined && "text" in last) {
      joined[joined.length - 1] = { text: last.text + segment.text };
    } else {
      joined.push(segment);
    }
  }
  return joined;
}

function trimWhiteSpace(text: string): string {
  let start = 0;
  let end = text.length;
  while (start < end && WHITE_SPACE.includes(text.charAt(start))) start++;
  while (end > start && WHITE_SPACE.includes(text.charAt(end - 1))) end--;
  const isEscaped = /(?:^|[^\\])(?:\\\\)*\\$/.test(text.slice(start, end));
  return text.slice(start, isEscaped ? end + 1 : end);
}

function unescapeText(text: string): string {
  let isQuoted = false;
  return text.replace(PIECE, (piece, hex: string | undefined, escaped: string | undefined) => {
    if (hex !== undefined) return String.fromCharCode(Number.parseInt(hex, 16));
    if (escaped !== undefined) {
      if (escaped === "n") return "\n";
      return escaped === "t" ? "\t" : escaped;
    }
    if (piece === "\\") return "";
    if (piece === '"') {
      isQuoted = !isQuoted;
      return "";
    }
    return !isQuoted && WHITE_SPACE.includes(piece.charAt(0)) ? " " : piece;
  });
}

function shownSegments(source: string, element: XmlElement): Segment[] {
  const segments = joinSegments(segmentsOf(source, element));
  const isPlain = segments.every((segment) => "text" in segment);
  return segments
    .map((segment) =>
      "tag" in segment
        ? segment
        : { text: unescapeText(isPlain ? trimWhiteSpace(segment.text) : segment.text) },
    )
    .filter((segment) => "tag" in segment || segment.text !== "");
}

const markPlainTags = (text: string) =>
  text
    .replace(ESCAPED_TAG_START, (found) => `&amp;${found.slice(1)}`)
    .replace(PLAIN_TAG_START, "&lt;");

const unmarkPlainTags = (text: string) =>
  text.replace(ESCAPED_TAG_START, (_, more: string) =>
    more === "" ? "<" : `&${more.slice("amp;".length)}lt;`,
  );

const joinShown = (segments: readonly Segment[], writeText: (text: string) => string) =>
  segments.map((segment) => ("tag" in segment ? segment.tag : writeText(segment.text))).join("");

function escapeText(text: string, isFirst: boolean, isLast: boolean): string {
  let escaped = text
    .replace(/[\\'"]/g, "\\$&")
    .replaceAll("\n", "\\n")
    .replaceAll("\t", "\\t")
    .replace(/[\p{Cc}\p{Surrogate}\uFFFE\uFFFF]/gu, escapeUnits("\\u"))
    .replace(/ (?= )/g, "\\u0020");
  if (isLast) escaped = escaped.replace(/ $/, "\\u0020");
  if (isFirst) escaped = escaped.replace(/^ /, "\\u0020").replace(/^[@?]/, "\\$&");
  return escaped;
}

const splitByTags = (text: string): Segment[] => {
  const segments: Segment[] = [];
  let at = 0;
  for (const found of text.matchAll(TAG)) {
    segments.push({ text: text.slice(at, found.index) }, { tag: found[0] });
    at = found.index + found[0].length;
  }
  segments.push({ text: text.slice(at) });
  return segments;
};

const writeSegments = (segments: readonly Segment[], encode: (text: string) => string) =>
  segments
    .map((segment, index) => {
      if ("tag" in segment) return segment.tag;
      const isLast = index === segments.length - 1;
      return encode(escapeText(unmarkPlainTags(segment.text), index === 0, isLast));
    })
    .join("");

const encodeXml = (text: string) => escapeXml(text, "\n");

const wrapped = (content: string) => `<string>${content}</string>`;

function hasReadableTags(content: string): boolean {
  try {
    return readXml(wrapped(content)).children.length > 0;
  } catch {
    return false;
  }
}

export function writeAndroidText(text: string, prefersCdata: boolean): string {
  const segments = splitByTags(text);
  if (segments.length > 1) {
    const content = writeSegments(segments, encodeXml);
    if (hasReadableTags(content)) return content;
  }
  const plain = escapeText(unmarkPlainTags(text), true, true);
  return prefersCdata && !plain.includes("]]>") ? `<![CDATA[${plain}]]>` : encodeXml(plain);
}

const comparable = (segments: readonly Segment[]) => JSON.stringify(segments);

export function readAndroidText(source: string, element: XmlElement): string {
  const segments = shownSegments(source, element);
  const text = joinShown(segments, (shown) => shown);
  if (!/[<&]/.test(text)) return text;
  const again = wrapped(writeAndroidText(text, false));
  const isUnambiguous = comparable(shownSegments(again, readXml(again))) === comparable(segments);
  return isUnambiguous ? text : joinShown(segments, markPlainTags);
}

export function needsFormattedFalse(text: string): boolean {
  const placeholders = [...text.matchAll(/%%|%n|%(\d+\$)?[-#+ 0,(]*\d*(?:\.\d+)?[a-zA-Z]/g)];
  const values = placeholders.filter(([found]) => found !== "%%" && found !== "%n");
  return values.length > 1 && values.some(([, position]) => position === undefined);
}
