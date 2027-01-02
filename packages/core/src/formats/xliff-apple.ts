import {
  APPLE_PLURALS,
  type AppleFormat,
  comparedApple,
  messageFromApple,
  ONE_TEXT_FOR_EVERY_NUMBER,
} from "./apple-plurals";
import {
  defineTextFormat,
  type FileEditor,
  leftOut,
  type OpenOptions,
  reasonOf,
  sourceTextsOf,
  Unholdable,
} from "./file-format";
import {
  byCategory,
  type Category,
  isBranching,
  isCategory,
  readPlural,
  variableOf,
} from "./plurals";
import {
  comparableForms,
  exactForms,
  messageFromForms,
  printfPlurals,
  updatedForms,
} from "./printf-plurals";
import { appleForText } from "./stringsdict";
import { applyEdits, type Edit, indentBefore, newlineOf, removeWithItsLine } from "./text-edits";
import type { Entry, FormatLoss, WriteOptions } from "./types";
import { isXcodeExport } from "./xcode-marks";
import { looksLikeXliff } from "./xliff";
import { setTargetEdits } from "./xliff-target";
import {
  readXliffDocument,
  refuseOtherTarget,
  sideFor,
  type XliffSide,
  type XliffUnit,
} from "./xliff-units";
import {
  appendEdits,
  attributeOf,
  escapeXml,
  escapeXmlAttribute,
  indentInside,
  isPlainContent,
  textContent,
} from "./xml";

const FORMAT_KEY = "NSStringLocalizedFormatKey";
const CATALOG_ID = /^([\s\S]*)\|==\|([\s\S]*)$/;
const DICTIONARY_ID =
  /^\/([\s\S]+):dict\/(?:NSStringLocalizedFormatKey|([^/]+):dict\/([^/]+)):dict\/:string$/;
const NO_COMMENT = /^No comment provided by engineer\.?$/;
const NUMBER_TOKEN = "%lld";

type Kind = "text" | "plural" | "format";
type Group = {
  name: string;
  kind: Kind;
  original: string;
  parts: Map<string, XliffUnit>;
  problem: string | undefined;
};

const partName = (variable: string, form: string) => `${variable}/${form}`;
const formOf = (part: string) => part.slice(part.lastIndexOf("/") + 1);

function placeOf(id: string): { name: string; kind: Kind; part: string } {
  const [, catalogName, variation] = CATALOG_ID.exec(id) ?? [];
  if (catalogName !== undefined && variation !== undefined) {
    return { name: catalogName, kind: "plural", part: variation.replace(/^plural\./, "") };
  }
  const [, name, variable, form] = DICTIONARY_ID.exec(id) ?? [];
  if (name === undefined) return { name: id, kind: "text", part: "" };
  const isFormat = variable === undefined || form === undefined;
  return { name, kind: "format", part: isFormat ? FORMAT_KEY : partName(variable, form) };
}

function groupUnits(units: readonly XliffUnit[]): Group[] {
  const groups = new Map<string, Group>();
  for (const unit of units) {
    const { name, kind, part } = placeOf(unit.id);
    const key = JSON.stringify([unit.file.original, kind, name]);
    const group = groups.get(key) ?? {
      name,
      kind,
      original: unit.file.original,
      parts: new Map(),
      problem: undefined,
    };
    groups.set(key, group);
    if (kind === "plural" && !isCategory(part)) {
      group.problem = part.startsWith("device")
        ? "differs by device, not by a number"
        : "has a variation that one plural cannot hold";
    }
    group.parts.set(part, unit);
  }
  return [...groups.values()];
}

const sourceKey = ({ parts }: Group) =>
  JSON.stringify([...parts].map(([part, { source }]) => [part, source && textContent(source)]));

function textsOn(group: Group, side: XliffSide): Map<string, string> | null {
  const texts = new Map<string, string>();
  for (const [part, unit] of group.parts) {
    const element = unit[side];
    if (element === undefined || attributeOf(element, "state") === "new") return null;
    if (!isPlainContent(element)) throw new Unholdable("has markup inside its text");
    texts.set(part, textContent(element));
  }
  return texts;
}

function appleFrom(texts: ReadonlyMap<string, string>): AppleFormat {
  const format = texts.get(FORMAT_KEY);
  if (format === undefined) throw new Unholdable(`has no ${FORMAT_KEY}`);
  const variables = new Map<string, { type: undefined; forms: Map<Category, string> }>();
  for (const [part, text] of texts) {
    if (part === FORMAT_KEY) continue;
    const category = formOf(part);
    if (!isCategory(category)) throw new Unholdable(`has the form "${category}"`);
    const name = part.slice(0, -category.length - 1);
    const variable = variables.get(name) ?? { type: undefined, forms: new Map() };
    variable.forms.set(category, text);
    variables.set(name, variable);
  }
  return { format, variables };
}

const catalogForms = (texts: ReadonlyMap<string, string>) =>
  new Map([...texts].flatMap(([part, text]) => (isCategory(part) ? [[part, text] as const] : [])));

function messageOf(group: Group, texts: ReadonlyMap<string, string>, lang: string): string {
  if (group.kind === "text") return texts.get("") ?? "";
  return group.kind === "plural"
    ? messageFromForms(catalogForms(texts), lang, APPLE_PLURALS)
    : messageFromApple(appleFrom(texts), lang);
}

function wantedParts(
  kind: Kind,
  text: string,
  current: ReadonlyMap<string, string> | null,
  options: WriteOptions,
  sourceText: string | undefined,
): Map<string, string> {
  if (kind === "text") {
    if (isBranching(text)) throw new Unholdable("is a plural, and the file has one text for it");
    return new Map([["", text]]);
  }
  if (kind === "plural") {
    const forms = catalogForms(current ?? new Map());
    return updatedForms(forms, text, options.lang, APPLE_PLURALS, NUMBER_TOKEN);
  }
  const before = current === null ? null : appleFrom(current);
  const { format, variables } = appleForText(text, options, before, sourceText);
  return new Map([
    [FORMAT_KEY, format],
    ...[...variables].flatMap(([name, { forms }]) =>
      [...forms].map(([category, form]) => [partName(name, category), form] as const),
    ),
  ]);
}

function idOf(kind: Kind, name: string, part: string): string {
  if (kind === "text") return name;
  if (kind === "plural") return `${name}|==|plural.${part}`;
  const path = part === FORMAT_KEY ? part : part.replace("/", ":dict/");
  return `/${name}:dict/${path}:dict/:string`;
}

const fallbackPart = (part: string) => `${part.slice(0, part.lastIndexOf("/") + 1)}other`;

const byForm = ([a]: readonly [string, string], [b]: readonly [string, string]) =>
  byCategory(formOf(a), formOf(b));

function kindFor(text: string): Kind {
  if (!isBranching(text)) return "text";
  try {
    readPlural(text);
    return "plural";
  } catch (error) {
    reasonOf(error);
    return "format";
  }
}

type NewUnit = { id: string; source: string; target: string; context: string | undefined };

function unitBlock(unit: NewUnit, newline: string, indent: string): string {
  const inner = `${newline}${indent}  `;
  const note =
    unit.context === undefined ? "<note/>" : `<note>${escapeXml(unit.context, newline)}</note>`;
  return [
    `<trans-unit id="${escapeXmlAttribute(unit.id)}" xml:space="preserve">`,
    `${inner}<source>${escapeXml(unit.source, newline)}</source>`,
    `${inner}<target state="translated">${escapeXml(unit.target, newline)}</target>`,
    `${inner}${note}${newline}${indent}</trans-unit>`,
  ].join("");
}

const CATALOG_FILE = "Localizable.xcstrings";
const DICTIONARY_FILE = "Localizable.stringsdict";

function fileBlock(original: string, { lang, sourceLang }: WriteOptions, body: string): string {
  return `  <file original="${original}" source-language="${escapeXmlAttribute(sourceLang ?? lang)}" target-language="${escapeXmlAttribute(lang)}" datatype="plaintext">
    <header>
      <tool tool-id="com.apple.dt.xcode" tool-name="Xcode" tool-version="15.0" build-num="15A240d"/>
    </header>
    <body>
${body}    </body>
  </file>
`;
}

function newExport(options: WriteOptions): string {
  return `<?xml version="1.0" encoding="UTF-8"?>
<xliff xmlns="urn:oasis:names:tc:xliff:document:1.2" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" version="1.2" xsi:schemaLocation="urn:oasis:names:tc:xliff:document:1.2 http://docs.oasis-open.org/xliff/v1.2/os/xliff-core-1.2-strict.xsd">
${fileBlock(CATALOG_FILE, options, "")}</xliff>
`;
}

function openExport(source: string, options: OpenOptions): FileEditor<string> {
  const document = readXliffDocument(source);
  const side = sideFor(document, options);
  const newline = newlineOf(source);
  const groups = groupUnits(document.units);
  const byName = new Map<string, { first: Group; along: Group[] }>();
  const entries: Entry[] = [];
  const losses: FormatLoss[] = [];
  const closed = new Map<string, string>();

  const ordered = [
    ...groups.filter((group) => group.kind === "format"),
    ...groups.filter((group) => group.kind !== "format"),
  ];
  for (const group of ordered) {
    const known = byName.get(group.name);
    if (known === undefined) {
      byName.set(group.name, { first: group, along: [] });
    } else if (known.first.kind === group.kind && sourceKey(known.first) === sourceKey(group)) {
      known.along.push(group);
    } else if (known.first.kind !== "format" || group.kind !== "text") {
      losses.push(
        leftOut(group.name, `has another text in ${group.original}, and the first one is used`),
      );
    }
  }
  const names = new Set(groups.map((group) => group.name));
  for (const name of names) {
    const first = byName.get(name)?.first;
    if (first === undefined) continue;
    try {
      if (first.problem !== undefined) throw new Unholdable(first.problem);
      const texts = textsOn(first, side);
      if (texts === null) continue;
      const notes = new Set([...first.parts.values()].map((unit) => unit.context ?? ""));
      const context = [...notes].filter((note) => note !== "" && !NO_COMMENT.test(note)).join("\n");
      const text = messageOf(first, texts, options.lang);
      entries.push({ name, text, ...(context === "" ? {} : { context }) });
    } catch (error) {
      const reason = reasonOf(error);
      byName.delete(name);
      closed.set(name, reason);
      losses.push(leftOut(name, reason));
    }
  }

  const sourceTexts = sourceTextsOf(options);
  const isNewFile = document.units.length === 0;
  const hasStates = document.units.some(({ target }) => target?.attributes.has("state"));
  const edits: Edit[] = [];
  const catalogBlocks: string[] = [];
  const dictionaryBlocks: string[] = [];
  const body = document.files[0]?.body;
  const indent = body === undefined ? "      " : indentInside(source, body, "  ");

  const setGroup = (group: Group, text: string) => {
    const current = new Map(
      [...group.parts].map(([part, unit]) => {
        const element = unit.target ?? unit.source;
        return [part, element === undefined ? "" : textContent(element)];
      }),
    );
    const wanted = wantedParts(group.kind, text, current, options, sourceTexts.get(group.name));
    const changes: Edit[] = [];
    const state = hasStates || group.original.endsWith(".xcstrings") ? "translated" : null;
    for (const [part, unit] of group.parts) {
      const next = wanted.get(part) ?? wanted.get(fallbackPart(part));
      if (next === undefined) throw new Unholdable("lacks a plural that the file has units for");
      const { target } = unit;
      const isDone = target !== undefined && attributeOf(target, "state") !== "new";
      if (isDone && textContent(target) === next) continue;
      changes.push(...setTargetEdits(source, unit, escapeXml(next, newline), state));
    }
    const last = [...group.parts.values()].at(-1);
    for (const [part, target] of [...wanted].sort(byForm)) {
      if (group.parts.has(part) || last === undefined) continue;
      const origin = group.parts.get(fallbackPart(part));
      if (origin === undefined) throw new Unholdable("has a plural that the file has no units for");
      const pad = indentBefore(source, last.element.start) ?? "";
      const block = unitBlock(
        {
          id: idOf(group.kind, group.name, part),
          source: origin.source === undefined ? "" : textContent(origin.source),
          target,
          context: last.context,
        },
        newline,
        pad,
      );
      changes.push({ start: last.element.end, end: last.element.end, text: newline + pad + block });
    }
    edits.push(...changes);
  };

  const alterationFor = (kind: Kind, text: string) =>
    kind === "format" && !isBranching(text) ? ONE_TEXT_FOR_EVERY_NUMBER : undefined;

  return {
    entries,
    losses,
    has: (name) => byName.has(name),

    set(name, text) {
      const found = byName.get(name);
      if (found === undefined) return undefined;
      refuseOtherTarget(document, options);
      if (side === "source") {
        throw new Unholdable(
          "is the source text, which Xcode takes from the app and not from here",
        );
      }
      for (const group of [found.first, ...found.along]) setGroup(group, text);
      return alterationFor(found.first.kind, text);
    },

    add({ name, text, context }) {
      const reason = closed.get(name);
      if (reason !== undefined) throw new Unholdable(reason);
      if (!isNewFile) {
        throw new Unholdable("is not in the file, and Xcode takes back only what it exported");
      }
      const sourceText = sourceTexts.get(name) ?? text;
      const kind = isBranching(sourceText) ? kindFor(sourceText) : kindFor(text);
      if (isBranching(text) && !isBranching(sourceText)) {
        throw new Unholdable("is a plural, and its source is one text");
      }
      const sourceOptions = { ...options, lang: options.sourceLang ?? options.lang };
      const sources = wantedParts(kind, sourceText, null, sourceOptions, sourceText);
      const targets = wantedParts(kind, text, null, options, sourceText);
      const blocks = [...targets].sort(byForm).map(([part, target]) => {
        const origin = sources.get(part) ?? sources.get(fallbackPart(part)) ?? sourceText;
        return unitBlock(
          { id: idOf(kind, name, part), source: origin, target, context },
          newline,
          indent,
        );
      });
      (kind === "format" ? dictionaryBlocks : catalogBlocks).push(...blocks);
      return alterationFor(kind, text);
    },

    remove(name) {
      const found = byName.get(name);
      if (found === undefined) return;
      if (side === "source") throw new Unholdable("is the source text, which comes from the app");
      for (const group of [found.first, ...found.along]) {
        for (const { target } of group.parts.values()) {
          if (target !== undefined) edits.push(removeWithItsLine(source, target.start, target.end));
        }
      }
    },

    finish() {
      if (body !== undefined) edits.push(...appendEdits(source, body, catalogBlocks, indent));
      if (dictionaryBlocks.length > 0) {
        const lines = dictionaryBlocks.map((block) => `      ${block}\n`).join("");
        const at = document.root.contentEnd;
        edits.push({ start: at, end: at, text: fileBlock(DICTIONARY_FILE, options, lines) });
      }
      return applyEdits(source, edits);
    },
  };
}

const printf = printfPlurals(APPLE_PLURALS);

const canonicalExport = (text: string, lang: string) =>
  kindFor(text) === "format"
    ? comparedApple(comparableForms, text, lang)
    : printf.canonical(text, lang);

const exactExport = (text: string, lang: string) =>
  kindFor(text) === "format" ? comparedApple(exactForms, text, lang) : printf.exact(text, lang);

export const xliffApple = defineTextFormat({
  id: "xliff-apple",
  extension: "xliff",
  multilingual: true,
  keepsContext: true,
  detect: (source, filename) =>
    looksLikeXliff(source, filename) &&
    isXcodeExport(source) &&
    readXliffDocument(source).files.length > 0,
  languages: (source) => readXliffDocument(source).languages,
  blank: newExport,
  open: openExport,
  plurals: { canonical: canonicalExport, exact: exactExport, variableOf },
});
