import {
  defineTextFormat,
  type FileEditor,
  hasExtension,
  leftOut,
  type OpenOptions,
  sourceTextsOf,
  Unholdable,
} from "./file-format";
import { applyEdits, type Edit, newlineOf, removeWithItsLine } from "./text-edits";
import type { Entry, FormatLoss } from "./types";
import { isXcodeExport } from "./xcode-marks";
import { setTargetEdits } from "./xliff-target";
import { readXliffDocument, refuseOtherTarget, sideFor, type XliffUnit } from "./xliff-units";
import {
  appendEdits,
  childElements,
  escapeXml,
  escapeXmlAttribute,
  indentInside,
  readXml,
  removalEdits,
  setContentEdit,
  type XmlElement,
} from "./xml";

const INLINE_ELEMENTS = ["g", "x", "bx", "ex", "bpt", "ept", "ph", "it", "mrk", "sub"];
const TAG = /<\/?([\p{L}_:][\p{L}\p{N}_:.-]*)(?:\s[^<>]*)?\/?>/gu;

function readInline(source: string, element: XmlElement): string {
  return element.children
    .map((child) => {
      if (child.kind === "text") return child.text;
      if (child.kind === "comment") return "";
      const opening = source.slice(child.start, child.contentStart);
      const closing = source.slice(child.contentEnd, child.end);
      return opening + readInline(source, child) + closing;
    })
    .join("");
}

const namesIn = (element: XmlElement): string[] =>
  childElements(element).flatMap((child) => [child.name, ...namesIn(child)]);

function writeInline(text: string, newline: string, knownNames: readonly string[]): string {
  const names = new Set([...INLINE_ELEMENTS, ...knownNames]);
  let content = "";
  let at = 0;
  for (const tag of text.matchAll(TAG)) {
    if (!names.has(tag[1] ?? "")) continue;
    content += escapeXml(text.slice(at, tag.index), newline) + tag[0];
    at = tag.index + tag[0].length;
  }
  if (at === 0) return escapeXml(text, newline);
  content += escapeXml(text.slice(at), newline);
  try {
    const wrapped = `<text>${content}</text>`;
    if (readInline(wrapped, readXml(wrapped)) === text) return content;
  } catch {
    return escapeXml(text, newline);
  }
  return escapeXml(text, newline);
}

function openXliff(source: string, options: OpenOptions): FileEditor<string> {
  const document = readXliffDocument(source);
  const side = sideFor(document, options);
  const newline = newlineOf(source);
  const units = new Map<string, XliffUnit>();
  const entries: Entry[] = [];
  const losses: FormatLoss[] = [];
  for (const unit of document.units) {
    if (units.has(unit.id)) {
      losses.push(leftOut(unit.id, "stands more than once in the file, and the first one is used"));
      continue;
    }
    units.set(unit.id, unit);
    const element = unit[side];
    if (element === undefined) continue;
    entries.push({
      name: unit.id,
      text: readInline(source, element),
      ...(unit.context === undefined ? {} : { context: unit.context }),
    });
  }

  const edits: Edit[] = [];
  const blocks: string[] = [];
  const sourceTexts = sourceTextsOf(options);
  const [file] = document.files;
  const parent = file?.body ?? file?.element ?? document.root;
  const indent = indentInside(source, parent, "  ");

  return {
    entries,
    losses,
    has: (name) => units.has(name),
    set(name, text) {
      const unit = units.get(name);
      if (unit === undefined) return undefined;
      refuseOtherTarget(document, options);
      const current = unit[side];
      const known = [unit.source, unit.target].flatMap((item) => (item ? namesIn(item) : []));
      const content = writeInline(text, newline, known);
      if (side === "source" && current !== undefined) {
        edits.push(setContentEdit(source, current, content));
      } else if (side === "source") {
        edits.push(setContentEdit(source, unit.element, `<source>${content}</source>`));
      } else {
        edits.push(...setTargetEdits(source, unit, content, null));
      }
      return undefined;
    },
    add({ name, text, context }) {
      refuseOtherTarget(document, options);
      if (file?.body === undefined) throw new Unholdable("has no <body> to go into");
      const inner = `${newline}${indent}  `;
      const original = side === "source" ? text : (sourceTexts.get(name) ?? name);
      const target =
        side === "source" ? "" : `${inner}<target>${writeInline(text, newline, [])}</target>`;
      const note =
        context === undefined ? "" : `${inner}<note>${escapeXml(context, newline)}</note>`;
      blocks.push(
        `<trans-unit id="${escapeXmlAttribute(name)}" xml:space="preserve">${inner}<source>${writeInline(original, newline, [])}</source>${target}${note}${newline}${indent}</trans-unit>`,
      );
      return undefined;
    },
    remove(name) {
      const unit = units.get(name);
      if (unit === undefined) return;
      if (side === "source") edits.push(...removalEdits(source, unit.element, null));
      else if (unit.target !== undefined) {
        edits.push(removeWithItsLine(source, unit.target.start, unit.target.end));
      }
    },
    finish: () => applyEdits(source, [...edits, ...appendEdits(source, parent, blocks, indent)]),
  };
}

function newFile({ lang, sourceLang }: { lang: string; sourceLang?: string }): string {
  const target =
    sourceLang === undefined || sourceLang === lang
      ? ""
      : ` target-language="${escapeXmlAttribute(lang)}"`;
  return `<?xml version="1.0" encoding="UTF-8"?>
<xliff version="1.2" xmlns="urn:oasis:names:tc:xliff:document:1.2">
  <file source-language="${escapeXmlAttribute(sourceLang ?? lang)}"${target} datatype="plaintext" original="tessera">
    <body>
    </body>
  </file>
</xliff>
`;
}

export const looksLikeXliff = (text: string, filename: string) =>
  hasExtension(filename, "xliff", "xlf") || /<(?:[\w-]+:)?xliff[\s>]/.test(text.slice(0, 5_000));

export const xliff = defineTextFormat({
  id: "xliff",
  extension: "xlf",
  multilingual: true,
  keepsContext: true,
  detect: (text, filename) =>
    looksLikeXliff(text, filename) &&
    readXliffDocument(text).units.length >= 0 &&
    !isXcodeExport(text),
  languages: (text) => readXliffDocument(text).languages,
  blank: newFile,
  open: openXliff,
});
