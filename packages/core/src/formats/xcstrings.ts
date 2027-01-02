import { APPLE_PLURALS } from "./apple-plurals";
import {
  defineTextFormat,
  type FileEditor,
  hasExtension,
  isSourceLanguage,
  leftOut,
  type OpenOptions,
  plainTag,
  reasonOf,
  sameLanguage,
  sourceTextsOf,
  Unholdable,
} from "./file-format";
import { type LocatedJson, type LocatedJsonMember, readLocatedJson } from "./json-text";
import { jsonWriter, type NewJsonMember, readJsonRoot } from "./json-tree";
import { type Category, isBranching, isCategory } from "./plurals";
import { messageFromForms, printfPlurals, updatedForms } from "./printf-plurals";
import { applyEdits, type Edit, failAt } from "./text-edits";
import type { FreshValue } from "./text-tree";
import type { Entry, FormatLoss, WriteOptions } from "./types";

const NUMBER_TOKEN = "%lld";
const TRANSLATED = "translated";

type JsonObject = Extract<LocatedJson, { type: "object" }>;
type Unit = { value: LocatedJson; text: string; state: LocatedJson | undefined };
type Content =
  | { kind: "text"; unit: Unit }
  | { kind: "plural"; forms: ReadonlyMap<Category, Unit>; object: JsonObject };
type Slot = {
  member: LocatedJsonMember;
  entry: JsonObject;
  localization: LocatedJsonMember | undefined;
  content: Content | null;
};

const memberOf = (node: LocatedJson | undefined, name: string): LocatedJsonMember | undefined =>
  node?.type === "object" ? node.members.findLast((member) => member.name === name) : undefined;

const valueIn = (node: LocatedJson | undefined, name: string) => memberOf(node, name)?.value;

const stringOf = (node: LocatedJson | undefined) =>
  node?.type === "string" ? node.value : undefined;

function readCatalog(source: string) {
  const root = readJsonRoot(source);
  const sourceLanguage = stringOf(valueIn(root, "sourceLanguage"));
  const strings = valueIn(root, "strings");
  if (sourceLanguage === undefined || strings?.type !== "object") {
    return failAt(source, root.start, 'a String Catalog needs "sourceLanguage" and "strings".');
  }
  return { root, sourceLanguage, strings };
}

function readUnit(holder: LocatedJson): Unit {
  const unit = valueIn(holder, "stringUnit");
  const value = valueIn(unit, "value");
  if (value?.type !== "string") throw new Unholdable("has no plain text");
  return { value, text: value.value, state: valueIn(unit, "state") };
}

function readContent(localization: LocatedJson): Content {
  if (memberOf(localization, "substitutions") !== undefined) {
    throw new Unholdable("has substitutions, which one plural cannot hold");
  }
  const variations = valueIn(localization, "variations");
  if (variations === undefined) return { kind: "text", unit: readUnit(localization) };
  const object = valueIn(variations, "plural");
  if (object?.type !== "object" || memberOf(variations, "device") !== undefined) {
    throw new Unholdable("differs by device, not by a number");
  }
  const forms = new Map<Category, Unit>();
  for (const { name, value } of object.members) {
    if (!isCategory(name))
      throw new Unholdable(`has the form "${name}", which is not a plural form`);
    forms.set(name, readUnit(value));
  }
  return { kind: "plural", forms, object };
}

const unitsOf = (content: Content) =>
  content.kind === "text" ? [content.unit] : [...content.forms.values()];

const formTexts = (forms: ReadonlyMap<Category, Unit>) =>
  new Map([...forms].map(([category, unit]) => [category, unit.text]));

const freshUnit = (text: string): FreshValue => ({
  group: [
    [
      "stringUnit",
      {
        group: [
          ["state", TRANSLATED],
          ["value", text],
        ],
      },
    ],
  ],
});

const inNameOrder = (a: string, b: string) => (a < b ? -1 : 1);

function freshContent(text: string, lang: string, isPlural: boolean): FreshValue {
  if (!isPlural) return freshUnit(text);
  const forms = updatedForms(new Map(), text, lang, APPLE_PLURALS, NUMBER_TOKEN);
  const group = [...forms]
    .sort(([a], [b]) => inNameOrder(a, b))
    .map(([category, form]) => [category, freshUnit(form)] as const);
  return { group: [["variations", { group: [["plural", { group }]] }]] };
}

function inOrder(object: JsonObject, name: string, value: FreshValue): NewJsonMember {
  const after = object.members.findLast((member) => member.name < name);
  return { name, value, after: after ?? "start" };
}

function openCatalog(source: string, options: OpenOptions): FileEditor<string> {
  const { root, sourceLanguage, strings } = readCatalog(source);
  const { lang } = options;
  const isSource = sameLanguage(lang, sourceLanguage);
  const entries: Entry[] = [];
  const losses: FormatLoss[] = [];
  const slots = new Map<string, Slot>();
  const closed = new Map<string, string>();
  const spelling = new Map([[plainTag(sourceLanguage), sourceLanguage]]);
  const seen = new Set<string>();

  for (const member of strings.members) {
    const { name, value: entry } = member;
    if (seen.has(name)) {
      failAt(source, member.start, `the key "${name}" appears more than once. Keep one of them.`);
    }
    seen.add(name);
    if (entry.type !== "object") failAt(source, entry.start, `"${name}" must hold an object.`);
    const localizations = valueIn(entry, "localizations");
    if (localizations?.type === "object") {
      for (const { name: tag } of localizations.members) spelling.set(plainTag(tag), tag);
    }
    const isFixed = valueIn(entry, "shouldTranslate");
    if (name === "" || (isFixed?.type === "literal" && isFixed.raw === "false")) {
      closed.set(name, "is not for translation in the file");
      continue;
    }
    const localization =
      localizations?.type === "object"
        ? localizations.members.findLast((candidate) => sameLanguage(candidate.name, lang))
        : undefined;
    try {
      const content = localization === undefined ? null : readContent(localization.value);
      slots.set(name, { member, entry, localization, content });
      const isNew =
        content !== null && unitsOf(content).some((unit) => stringOf(unit.state) === "new");
      const comment = stringOf(valueIn(entry, "comment"));
      const context = comment === undefined ? {} : { context: comment };
      if (content === null || (isNew && !isSource)) {
        if (isSource) entries.push({ name, text: name, ...context });
        continue;
      }
      const text =
        content.kind === "text"
          ? content.unit.text
          : messageFromForms(formTexts(content.forms), lang, APPLE_PLURALS);
      entries.push({ name, text, ...context });
    } catch (error) {
      const reason = reasonOf(error);
      slots.delete(name);
      closed.set(name, reason);
      losses.push(leftOut(name, reason));
    }
  }

  const writer = jsonWriter(source, root);
  const sourceTexts = sourceTextsOf(options);
  const edits: Edit[] = [];
  const added: NewJsonMember[] = [];
  const removed = new Set<LocatedJsonMember>();
  const spelled = (tag: string) => spelling.get(plainTag(tag)) ?? tag;
  const replace = ({ start, end }: LocatedJson, text: string) => edits.push({ start, end, text });

  const setUnit = (unit: Unit, text: string) => {
    if (unit.text !== text) replace(unit.value, writer.text(text));
    if (unit.state !== undefined && stringOf(unit.state) !== TRANSLATED) {
      replace(unit.state, writer.text(TRANSLATED));
    }
  };
  const setPlural = (content: Extract<Content, { kind: "plural" }>, text: string) => {
    const current = formTexts(content.forms);
    const wanted = updatedForms(current, text, lang, APPLE_PLURALS, NUMBER_TOKEN);
    for (const [category, unit] of content.forms) {
      const form = wanted.get(category);
      if (form !== undefined) setUnit(unit, form);
    }
    const gone = content.object.members.filter(({ name }) => isCategory(name) && !wanted.has(name));
    const fresh = [...wanted]
      .filter(([category]) => !content.forms.has(category))
      .map(([category, form]) => inOrder(content.object, category, freshUnit(form)));
    if (gone.length > 0 || fresh.length > 0) {
      edits.push(...writer.memberEdits(content.object, new Set(gone), fresh));
    }
  };
  const addLocalization = ({ entry }: Slot, value: FreshValue) => {
    const localizations = valueIn(entry, "localizations");
    const tag = spelled(lang);
    edits.push(
      ...(localizations?.type === "object"
        ? writer.memberEdits(localizations, new Set(), [inOrder(localizations, tag, value)])
        : writer.memberEdits(entry, new Set(), [
            inOrder(entry, "localizations", { group: [[tag, value]] }),
          ])),
    );
  };

  return {
    entries,
    losses,
    has: (name) => slots.has(name),

    set(name, text) {
      const slot = slots.get(name);
      if (slot === undefined) return undefined;
      const { content, localization } = slot;
      const isPlural = isBranching(text);
      if (content === null || localization === undefined) {
        const needsPlural = isPlural || isBranching(sourceTexts.get(name) ?? "");
        addLocalization(slot, freshContent(text, lang, needsPlural));
      } else if (content.kind === "plural") {
        setPlural(content, text);
      } else if (isPlural && !isBranching(content.unit.text)) {
        const indent = /^[ \t]*/.exec(
          source.slice(source.lastIndexOf("\n", localization.start) + 1, localization.start),
        );
        replace(
          localization.value,
          writer.fresh(freshContent(text, lang, true), indent?.[0] ?? ""),
        );
      } else {
        setUnit(content.unit, text);
      }
      return undefined;
    },

    add({ name, text, context }) {
      const reason = closed.get(name);
      if (reason !== undefined) throw new Unholdable(reason);
      const sourceText = isSource ? text : sourceTexts.get(name);
      const isPlural = isBranching(text) || isBranching(sourceText ?? "");
      const localizations = new Map<string, FreshValue>([
        [spelled(lang), freshContent(text, lang, isPlural)],
      ]);
      if (isSource && text === name) localizations.delete(spelled(lang));
      if (!isSource && sourceText !== undefined && sourceText !== name) {
        const value = freshContent(sourceText, sourceLanguage, isBranching(sourceText));
        localizations.set(sourceLanguage, value);
      }
      const group: [string, FreshValue][] = [
        ...(context === undefined ? [] : [["comment", context] satisfies [string, FreshValue]]),
        ["extractionState", "manual"],
      ];
      if (localizations.size > 0) {
        const sorted = [...localizations].sort(([a], [b]) => inNameOrder(a, b));
        group.push(["localizations", { group: sorted }]);
      }
      added.push(inOrder(strings, name, { group }));
      return undefined;
    },

    remove(name) {
      const slot = slots.get(name);
      if (slot === undefined) return;
      if (isSource) {
        removed.add(slot.member);
        return;
      }
      const localizations = memberOf(slot.entry, "localizations");
      if (slot.localization === undefined || localizations?.value.type !== "object") return;
      const isOnly = localizations.value.members.length === 1;
      edits.push(
        ...(isOnly
          ? writer.memberEdits(slot.entry, new Set([localizations]), [])
          : writer.memberEdits(localizations.value, new Set([slot.localization]), [])),
      );
    },

    finish() {
      const sorted = added.sort((a, b) => inNameOrder(a.name, b.name));
      const own =
        removed.size > 0 || sorted.length > 0 ? writer.memberEdits(strings, removed, sorted) : [];
      return applyEdits(source, [...edits, ...own]);
    },
  };
}

const emptyCatalog = (options: WriteOptions) => {
  const language = isSourceLanguage(options) ? options.lang : (options.sourceLang ?? options.lang);
  return `{
  "sourceLanguage" : ${JSON.stringify(language)},
  "strings" : {

  },
  "version" : "1.0"
}`;
};

export const xcstrings = defineTextFormat({
  id: "xcstrings",
  extension: "xcstrings",
  multilingual: true,
  keepsContext: true,
  escapesSurrogates: true,
  detect(source, filename) {
    const root = readLocatedJson(source);
    if (hasExtension(filename, "xcstrings")) return root.type === "object";
    return (
      stringOf(valueIn(root, "sourceLanguage")) !== undefined &&
      valueIn(root, "strings")?.type === "object"
    );
  },
  languages(source) {
    const { sourceLanguage, strings } = readCatalog(source);
    const tags = new Map([[plainTag(sourceLanguage), sourceLanguage]]);
    for (const { value } of strings.members) {
      const localizations = valueIn(value, "localizations");
      if (localizations?.type !== "object") continue;
      for (const { name } of localizations.members) {
        if (!tags.has(plainTag(name))) tags.set(plainTag(name), name);
      }
    }
    return [...tags.values()];
  },
  blank: emptyCatalog,
  open: openCatalog,
  plurals: printfPlurals(APPLE_PLURALS),
});
