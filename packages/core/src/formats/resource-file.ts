import {
  type FileEditor,
  leftOut,
  type OpenOptions,
  reasonOf,
  sourceTextsOf,
  Unholdable,
} from "./file-format";
import { incompleteLists, LIST_ITEM } from "./list-names";
import { byCategory, type Category, isBranching, isCategory, type PluralStyle } from "./plurals";
import { messageFromForms, updatedForms } from "./printf-plurals";
import { applyEdits, type Edit, failAt, newlineOf } from "./text-edits";
import type { Entry, FormatLoss } from "./types";
import {
  appendEdits,
  attributeOf,
  childElements,
  commentAbove,
  commentText,
  indentInside,
  readXml,
  removalEdits,
  setContentEdit,
  writeComment,
  type XmlElement,
} from "./xml";

export const RESOURCE_PLURALS: PluralStyle = {
  zeroMeansExactlyZero: false,
  needsEveryCategory: false,
  takesOrdinals: false,
};

export type ResourceDialect = {
  name: string;
  numberToken: string;
  resourceName: RegExp;
  readText(source: string, element: XmlElement): string;
  writeText(text: string, prefersCdata: boolean): string;
  lossOnChange(element: XmlElement): string | undefined;
  isReference(source: string, element: XmlElement): boolean;
  needsFormattedFalse(text: string): boolean;
};

type Slot =
  | { kind: "text"; element: XmlElement; owner: XmlElement }
  | { kind: "item"; element: XmlElement; owner: XmlElement; list: string }
  | { kind: "plural"; element: XmlElement; forms: ReadonlyMap<Category, XmlElement> };

const UNIT = "    ";
export const NEW_RESOURCE_FILE =
  '<?xml version="1.0" encoding="utf-8"?>\n<resources>\n</resources>\n';

const isPlainString = (element: XmlElement) =>
  element.name === "string" ||
  (element.name === "item" && attributeOf(element, "type") === "string");

const isCdataOnly = (element: XmlElement) => {
  const filled = element.children.filter(
    (child) => child.kind !== "text" || child.text.trim() !== "",
  );
  const [only, another] = filled;
  return only?.kind === "text" && only.isCdata && another === undefined;
};

export function openResourceFile(
  source: string,
  options: OpenOptions,
  dialect: ResourceDialect,
): FileEditor<string> {
  const root = readXml(source);
  if (root.name !== "resources") {
    failAt(source, root.start, "a file of string resources must start with <resources>.");
  }
  const newline = newlineOf(source);
  const indent = indentInside(source, root, UNIT);
  const entries: Entry[] = [];
  const losses: FormatLoss[] = [];
  const slots = new Map<string, Slot>();
  const closed = new Map<string, string>();
  const lists = new Map<string, { element: XmlElement; size: number }>();
  const { lang } = options;
  const sourceTexts = sourceTextsOf(options);

  const contextOf = (element: XmlElement) => {
    const context = commentText(commentAbove(source, root, element));
    return context === undefined ? {} : { context };
  };
  const close = (name: string, reason: string) => {
    closed.set(name, reason);
    losses.push(leftOut(name, reason));
  };

  const readPluralElement = (name: string, element: XmlElement) => {
    const forms = new Map<Category, XmlElement>();
    for (const item of childElements(element, "item")) {
      const quantity = attributeOf(item, "quantity")?.trim() ?? "";
      if (!isCategory(quantity)) {
        throw new Unholdable(`has the quantity "${quantity}", which ${dialect.name} does not know`);
      }
      forms.set(quantity, item);
    }
    const texts = new Map([...forms].map(([key, item]) => [key, dialect.readText(source, item)]));
    const text = messageFromForms(texts, lang, RESOURCE_PLURALS);
    entries.push({ name, text, ...contextOf(element) });
    slots.set(name, { kind: "plural", element, forms });
  };

  for (const element of childElements(root)) {
    const name = attributeOf(element, "name");
    const isList = element.name === "string-array";
    if (name === undefined || !(isPlainString(element) || isList || element.name === "plurals")) {
      continue;
    }
    const items = isPlainString(element) ? [element] : childElements(element, "item");
    const isFixed = /^false$/i.test(attributeOf(element, "translatable") ?? "");
    if (isFixed || (items.length > 0 && items.every((item) => dialect.isReference(source, item)))) {
      closed.set(name, "is not for translation in the file");
      continue;
    }
    try {
      if (element.attributes.has("product")) throw new Unholdable("differs by product");
      if (element.name === "plurals") {
        readPluralElement(name, element);
      } else if (isList) {
        lists.set(name, { element, size: items.length });
        items.forEach((item, index) => {
          const itemName = `${name}[${index}]`;
          slots.set(itemName, { kind: "item", element: item, owner: element, list: name });
          const text = dialect.readText(source, item);
          entries.push({ name: itemName, text, ...contextOf(element) });
        });
      } else {
        slots.set(name, { kind: "text", element, owner: root });
        entries.push({ name, text: dialect.readText(source, element), ...contextOf(element) });
      }
    } catch (error) {
      close(name, reasonOf(error));
    }
  }
  const texts = new Map(entries.map((entry) => [entry.name, entry.text]));
  const edits: Edit[] = [];
  const blocks: string[] = [];
  const newItems = new Map<string, Map<number, Entry>>();
  const incomplete = incompleteLists({ sourceTexts, wantedNames: options.wantedNames });
  const removedLists = new Set<string>();

  const setElement = (element: XmlElement, text: string) => {
    edits.push(setContentEdit(source, element, dialect.writeText(text, isCdataOnly(element))));
  };
  const itemLine = (text: string, quantity?: Category) =>
    `<item${quantity === undefined ? "" : ` quantity="${quantity}"`}>${dialect.writeText(text, false)}</item>`;
  const noteLine = (context: string | undefined) =>
    context === undefined ? "" : writeComment(context, newline, indent) + newline + indent;
  const block = (tag: string, name: string, context: string | undefined, items: string[]) =>
    [
      `${noteLine(context)}<${tag} name="${name}">`,
      ...items.map((item) => indent + UNIT + item),
      `${indent}</${tag}>`,
    ].join(newline);

  const setPlural = (slot: Extract<Slot, { kind: "plural" }>, text: string) => {
    const current = new Map(
      [...slot.forms].map(([category, item]) => [category, dialect.readText(source, item)]),
    );
    const wanted = updatedForms(current, text, lang, RESOURCE_PLURALS, dialect.numberToken);
    for (const [category, item] of slot.forms) {
      const form = wanted.get(category);
      if (form === undefined) edits.push(...removalEdits(source, item, null));
      else if (form !== current.get(category)) setElement(item, form);
    }
    const missing = [...wanted.keys()].filter((category) => !slot.forms.has(category));
    const inner = indentInside(source, slot.element, UNIT);
    const lines = missing
      .sort(byCategory)
      .map((category) => itemLine(wanted.get(category) ?? "", category));
    edits.push(...appendEdits(source, slot.element, lines, inner));
  };

  const checkName = (name: string) => {
    if (!dialect.resourceName.test(name)) {
      throw new Unholdable(`is not a name that ${dialect.name} accepts for a resource`);
    }
    const reason = closed.get(name);
    if (reason !== undefined) throw new Unholdable(reason);
  };

  const addItem = (list: string, index: number, entry: Entry) => {
    checkName(list);
    if (incomplete.has(list)) {
      throw new Unholdable(`belongs to the list ${list}, which needs a text for every item`);
    }
    if (isBranching(entry.text)) throw new Unholdable("is a plural or a select inside a list");
    const known = lists.get(list);
    const items = newItems.get(list) ?? new Map<number, Entry>();
    if (known !== undefined && index !== known.size + items.size) {
      throw new Unholdable("has no place in the list of the file");
    }
    items.set(index, entry);
    newItems.set(list, items);
  };

  return {
    entries,
    losses,
    has: (name) => slots.has(name),

    set(name, text) {
      const slot = slots.get(name);
      if (slot === undefined) return undefined;
      if (slot.kind === "plural") {
        setPlural(slot, text);
        return [...slot.forms.values()]
          .map(dialect.lossOnChange)
          .find((loss) => loss !== undefined);
      }
      if (isBranching(text) && !isBranching(texts.get(name) ?? "")) {
        throw new Unholdable("is a plural or a select, and the file has one text for this key");
      }
      const { element } = slot;
      setElement(element, text);
      if (
        slot.kind === "text" &&
        dialect.needsFormattedFalse(text) &&
        !element.attributes.has("formatted")
      ) {
        const at = element.start + 1 + element.name.length;
        edits.push({ start: at, end: at, text: ' formatted="false"' });
      }
      return dialect.lossOnChange(element);
    },

    add(entry) {
      const { name, text, context } = entry;
      const [, list, index] = LIST_ITEM.exec(name) ?? [];
      if (list !== undefined) {
        addItem(list, Number(index), entry);
        return undefined;
      }
      checkName(name);
      if (isBranching(text) || isBranching(sourceTexts.get(name) ?? "")) {
        const forms = updatedForms(new Map(), text, lang, RESOURCE_PLURALS, dialect.numberToken);
        const items = [...forms]
          .sort(([a], [b]) => byCategory(a, b))
          .map(([category, form]) => itemLine(form, category));
        blocks.push(block("plurals", name, context, items));
        return undefined;
      }
      const formatted = dialect.needsFormattedFalse(text) ? ' formatted="false"' : "";
      const content = dialect.writeText(text, false);
      blocks.push(`${noteLine(context)}<string name="${name}"${formatted}>${content}</string>`);
      return undefined;
    },

    remove(name) {
      const slot = slots.get(name);
      if (slot === undefined) return;
      if (slot.kind !== "item") {
        edits.push(...removalEdits(source, slot.element, commentAbove(source, root, slot.element)));
        return;
      }
      const size = lists.get(slot.list)?.size ?? 0;
      const names = Array.from({ length: size }, (_, index) => `${slot.list}[${index}]`);
      const goesAsAWhole = names.every(
        (item) => options.remove?.includes(item) && !options.wantedNames.has(item),
      );
      if (!goesAsAWhole) {
        throw new Unholdable("is an item of a list, where every item keeps its place");
      }
      if (removedLists.has(slot.list)) return;
      removedLists.add(slot.list);
      edits.push(...removalEdits(source, slot.owner, commentAbove(source, root, slot.owner)));
    },

    finish() {
      for (const [list, items] of newItems) {
        const lines = [...items].sort(([a], [b]) => a - b).map(([, entry]) => itemLine(entry.text));
        const known = lists.get(list);
        if (known === undefined) {
          blocks.push(block("string-array", list, items.get(0)?.context, lines));
        } else {
          const inner = indentInside(source, known.element, UNIT);
          edits.push(...appendEdits(source, known.element, lines, inner));
        }
      }
      return applyEdits(source, [...edits, ...appendEdits(source, root, blocks, indent)]);
    },
  };
}
