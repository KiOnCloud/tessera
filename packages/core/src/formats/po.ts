import {
  defineTextFormat,
  type FileEditor,
  hasExtension,
  isSourceLanguage,
  leftOut,
  type OpenOptions,
  reasonOf,
  sourceTextsOf,
  Unholdable,
} from "./file-format";
import { DEFAULT_VARIABLE, isBranching, variableOf } from "./plurals";
import { CONTEXT_END, flagsOf, nameOf, type PoUnit, quotePo, readPoFile } from "./po-file";
import { headerOf, type PluralRule, pluralRuleFor, readPluralRule } from "./po-plural-rules";
import { comparedPo, messageFromPo, type PoTexts, pluralIdFor, poFromMessage } from "./po-plurals";
import { comparableForms, exactForms, numberTokenOf } from "./printf-plurals";
import { applyEdits, type Edit, newlineOf } from "./text-edits";
import type { Entry, FormatLoss, WriteOptions } from "./types";

const PLAIN_NUMBER = "%d";
const NAMED_NUMBER = `{${DEFAULT_VARIABLE}}`;
const TWO_FORMS = readPluralRule("nplurals=2; plural=(n != 1);");
const KEY_LIKE = /^[\w-]+(?:[._:/][\w-]+)+$/;

const isPluralUnit = (unit: PoUnit) => unit.plural !== undefined || unit.forms.size > 1;

function pluralLineOf(header: string): string | undefined {
  const line = header.split("\n").find((candidate) => /^Plural-Forms:/i.test(candidate));
  const isTemplate = line?.includes("INTEGER") ?? false;
  return isTemplate ? undefined : line?.slice(line.indexOf(":") + 1);
}

function numberTokenFor(unit: PoUnit): string {
  const texts = [...unit.forms.values(), unit.plural, unit.id].flatMap((literal) =>
    literal === undefined ? [] : [literal.text],
  );
  for (const text of texts) {
    const token = numberTokenOf([text]);
    if (token !== undefined) return token;
  }
  return texts.some((text) => text.includes(NAMED_NUMBER)) ? NAMED_NUMBER : PLAIN_NUMBER;
}

const contextLines = (context: string | undefined) =>
  context === undefined ? [] : context.split(/\r\n?|\n/).map((line) => `#. ${line}`.trimEnd());

function idLines(name: string): string[] {
  const separator = name.indexOf(CONTEXT_END);
  const id = `msgid ${quotePo(name.slice(separator + 1))}`;
  return separator < 0 ? [id] : [`msgctxt ${quotePo(name.slice(0, separator))}`, id];
}

function refuseEmpty(text: string): void {
  if (text === "") throw new Unholdable("is empty, which gettext takes for not translated");
}

function openPo(source: string, options: OpenOptions): FileEditor<string> {
  const { lang } = options;
  const isSource = isSourceLanguage(options);
  const units = readPoFile(source);
  const newline = newlineOf(source);
  const header = units.find((unit) => nameOf(unit) === "");
  const pluralLine = pluralLineOf(header?.forms.get(0)?.text ?? "");
  const byName = new Map<string, PoUnit>();
  const entries: Entry[] = [];
  const losses: FormatLoss[] = [];
  const sourceTexts = sourceTextsOf(options);

  const ruleInFile = (formCount: number): PluralRule => {
    if (pluralLine !== undefined) return readPluralRule(pluralLine);
    const own = pluralRuleFor(lang);
    if (formCount === own.count || formCount === 0) return own;
    if (formCount === TWO_FORMS.count) return TWO_FORMS;
    throw new Unholdable("has plural forms, and the file has no Plural-Forms that explain them");
  };

  const textOf = (unit: PoUnit): string | undefined => {
    const texts = new Map([...unit.forms].map(([index, literal]) => [index, literal.text]));
    const isEmpty = [...texts.values()].every((text) => text === "");
    if (isEmpty) {
      if (!isSource || unit.id.text === "" || KEY_LIKE.test(unit.id.text)) return undefined;
      if (unit.plural === undefined) return unit.id.text;
      const own = new Map([unit.id.text, unit.plural.text].entries());
      return messageFromPo(own, TWO_FORMS, lang);
    }
    if (!isPluralUnit(unit)) return texts.get(0);
    return messageFromPo(texts, ruleInFile(texts.size), lang);
  };

  for (const unit of units) {
    const name = nameOf(unit);
    if (name === "") continue;
    byName.set(name, unit);
    try {
      if (unit.fuzzyLine !== undefined) {
        throw new Unholdable("is marked fuzzy, which means that nobody has confirmed the text");
      }
      const text = textOf(unit);
      const context = unit.notes.join("\n").trim();
      if (text !== undefined) entries.push({ name, text, ...(context === "" ? {} : { context }) });
    } catch (error) {
      losses.push(leftOut(name, reasonOf(error)));
    }
  }

  const texts = new Map(entries.map((entry) => [entry.name, entry.text]));
  const edits: Edit[] = [];
  const blocks: string[] = [];
  const removed = new Set<PoUnit>();
  let needsRule = false;

  const literalFor = (text: string, isWrapped: boolean) => {
    const lines = text.split(/(?<=\n)/);
    return isWrapped && lines.length > 1
      ? ['""', ...lines.map(quotePo)].join(newline)
      : quotePo(text);
  };
  const confirm = ({ fuzzyLine }: PoUnit) => {
    if (fuzzyLine === undefined) return;
    const line = source.slice(fuzzyLine.start, fuzzyLine.end);
    const flags = flagsOf(line).filter((flag) => flag !== "fuzzy");
    const ending = /\r?\n$/.exec(line)?.[0] ?? "";
    const text = flags.length === 0 ? "" : `#, ${flags.join(", ")}${ending}`;
    edits.push({ ...fuzzyLine, text });
  };
  const wantedTexts = (unit: PoUnit, text: string, name: string): PoTexts => {
    if (!isPluralUnit(unit)) {
      if (isBranching(text) && !isBranching(texts.get(name) ?? unit.id.text)) {
        throw new Unholdable("is a plural or a select, and the file has one text for this key");
      }
      return { texts: new Map([[0, text]]), alteration: undefined };
    }
    const isFilled = [...unit.forms.values()].some((literal) => literal.text !== "");
    const rule = ruleInFile(isFilled ? unit.forms.size : 0);
    const wanted = poFromMessage(text, rule, lang, numberTokenFor(unit));
    const isPositioned = [...wanted.texts.values()].some((form) => /%\d+\$/.test(form));
    if (unit.isPython && isPositioned) {
      throw new Unholdable("prints its number twice, which Python takes only with a name");
    }
    if (pluralLine === undefined) needsRule = true;
    return wanted;
  };
  const insertRule = () => {
    const line = quotePo(`Plural-Forms: ${headerOf(pluralRuleFor(lang))}\n`);
    const literal = header?.forms.get(0);
    if (literal === undefined) {
      const at = source.startsWith("\uFEFF") ? 1 : 0;
      const charset = quotePo("Content-Type: text/plain; charset=UTF-8\n");
      const lines = ['msgid ""', 'msgstr ""', charset, line, "", ""];
      edits.push({ start: at, end: at, text: lines.join(newline) });
      return;
    }
    const old = /"Plural-Forms:[^"]*"/i.exec(source.slice(literal.start, literal.end));
    const start = old === null ? literal.end : literal.start + old.index;
    const end = old === null ? start : start + old[0].length;
    edits.push({ start, end, text: old === null ? newline + line : line });
  };
  const insertBlocks = () => {
    const last = units.findLast((unit) => !removed.has(unit));
    const added = blocks.join(newline + newline);
    if (last !== undefined) {
      const after = last.end < source.length ? "" : newline;
      const text = newline + newline + added + after;
      edits.push({ start: last.end, end: last.end, text });
      return;
    }
    const at = units[0]?.start ?? source.length;
    const gap = source.slice(units.at(-1)?.end ?? at).trim() === "" ? "" : newline;
    edits.push({ start: at, end: at, text: added + newline + gap });
  };

  return {
    entries,
    losses,
    has: (name) => byName.has(name),

    set(name, text) {
      const unit = byName.get(name);
      if (unit === undefined) return undefined;
      refuseEmpty(text);
      const wanted = wantedTexts(unit, text, name);
      let at = unit.end;
      for (const [index, form] of wanted.texts) {
        const literal = unit.forms.get(index);
        if (literal === undefined) {
          const keyword = isPluralUnit(unit) ? `msgstr[${index}]` : "msgstr";
          edits.push({ start: at, end: at, text: `${newline}${keyword} ${quotePo(form)}` });
          continue;
        }
        at = literal.end;
        if (literal.text !== form) {
          const { start, end, isWrapped } = literal;
          edits.push({ start, end, text: literalFor(form, isWrapped) });
        }
      }
      confirm(unit);
      return wanted.alteration;
    },

    add({ name, text, context }) {
      if (name === "") throw new Unholdable("has no name, which is the header of a PO file");
      refuseEmpty(text);
      const sourceText = sourceTexts.get(name);
      const lines = [...contextLines(context), ...idLines(name)];
      if (!isBranching(text) && !isBranching(sourceText ?? "")) {
        blocks.push([...lines, `msgstr ${quotePo(text)}`].join(newline));
        return undefined;
      }
      const wanted = poFromMessage(text, ruleInFile(0), lang, PLAIN_NUMBER);
      if (pluralLine === undefined) needsRule = true;
      const id = name.slice(name.indexOf(CONTEXT_END) + 1);
      lines.push(`msgid_plural ${quotePo(pluralIdFor(sourceText) ?? id)}`);
      for (const [index, form] of wanted.texts) lines.push(`msgstr[${index}] ${quotePo(form)}`);
      blocks.push(lines.join(newline));
      return wanted.alteration;
    },

    remove(name) {
      const unit = byName.get(name);
      if (unit === undefined) return;
      removed.add(unit);
      const rest = source.slice(unit.end);
      const ending = /^[ \t]*(?:\r?\n|$)(?:[ \t]*\r?\n)?/.exec(rest)?.[0] ?? "";
      edits.push({ start: unit.start, end: unit.end + ending.length, text: "" });
    },

    finish() {
      if (needsRule) insertRule();
      if (blocks.length > 0) insertBlocks();
      return applyEdits(source, edits);
    },
  };
}

function pluralField(lang: string): string[] {
  try {
    return [`Plural-Forms: ${headerOf(pluralRuleFor(lang))}`];
  } catch (error) {
    reasonOf(error);
    return [];
  }
}

function newPo({ lang }: WriteOptions): string {
  const fields = [
    "MIME-Version: 1.0",
    "Content-Type: text/plain; charset=UTF-8",
    "Content-Transfer-Encoding: 8bit",
    `Language: ${lang.replaceAll("-", "_")}`,
    ...pluralField(lang),
  ];
  return `msgid ""\nmsgstr ""\n${fields.map((field) => `${quotePo(`${field}\n`)}\n`).join("")}`;
}

export const po = defineTextFormat({
  id: "po",
  extension: "po",
  keepsContext: true,
  detect: (source, filename) =>
    hasExtension(filename, "po", "pot") ||
    (/^msgid[ \t]*"/m.test(source) && readPoFile(source).length > 0),
  blank: newPo,
  open: openPo,
  plurals: {
    canonical: (text, lang) => comparedPo(comparableForms, text, lang),
    exact: (text, lang) => comparedPo(exactForms, text, lang),
    variableOf,
  },
});
