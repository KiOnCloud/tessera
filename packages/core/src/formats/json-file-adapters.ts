import { arb, LOCALE, localeOf } from "./arb";
import {
  defineTextFormat,
  type FileEditor,
  type OpenOptions,
  sourceTextsOf,
  Unholdable,
} from "./file-format";
import { jsonFlat } from "./json-flat";
import { jsonNested } from "./json-nested";
import { readObject } from "./json-text";
import { readJsonTree } from "./json-tree";
import { editNestedTexts } from "./nested-texts";
import type { Insertion, TreeMember, TreeNode } from "./text-tree";
import type { Entry, FileAdapter, FormatAdapter } from "./types";

const EMPTY_OBJECT = "{}\n";

export const nestedOptionsOf = (options: OpenOptions) => ({
  lang: options.lang,
  sourceTexts: sourceTextsOf(options),
  wantedNames: options.wantedNames,
});

function plainJson(adapter: FormatAdapter, isFlat: boolean): FileAdapter {
  return defineTextFormat({
    id: adapter.id,
    extension: "json",
    escapesSurrogates: true,
    detect: (text, filename) => adapter.detect(text, filename),
    blank: () => EMPTY_OBJECT,
    open(text, options) {
      const { entries } = adapter.parse(text);
      const editor = editNestedTexts(
        readJsonTree(text),
        { isFlat, hasLists: false, plurals: null },
        nestedOptionsOf(options),
      );
      return { ...editor, entries };
    },
  });
}

export const jsonFlatFile = plainJson(jsonFlat, true);
export const jsonNestedFile = plainJson(jsonNested, false);

function openArb(text: string): FileEditor<string> {
  const { entries } = arb.parse(text);
  const tree = readJsonTree(text);
  const members = new Map(tree.root.members.map((member) => [member.name, member]));
  const names = new Set(entries.map((entry) => entry.name));
  const texts = new Map<TreeNode, string>();
  const removed = new Set<TreeMember>();
  const added: Insertion[] = [];

  return {
    entries,
    losses: [],
    has: (name) => names.has(name),
    set(name, value) {
      const member = members.get(name);
      if (member !== undefined) texts.set(member.value, value);
      return undefined;
    },
    add({ name, text: value, context }: Entry) {
      if (name.startsWith("@")) {
        throw new Unholdable("starts with @, which an ARB file reserves for its own data");
      }
      added.push({ name, value });
      if (context !== undefined) {
        added.push({ name: `@${name}`, value: { group: [["description", context]] } });
      }
      return undefined;
    },
    remove(name) {
      for (const own of [name, `@${name}`]) {
        const member = members.get(own);
        if (member !== undefined) removed.add(member);
      }
    },
    finish: () =>
      tree.write({ texts, appended: new Map(), groups: [{ group: tree.root, removed, added }] }),
  };
}

export const arbFile = defineTextFormat({
  id: "arb",
  extension: "arb",
  keepsContext: true,
  escapesSurrogates: true,
  detect: (text, filename) => arb.detect(text, filename),
  languages(text) {
    const locale = localeOf(readObject(text));
    return locale === undefined ? [] : [locale];
  },
  blank: ({ lang }) => `{\n  "${LOCALE}": ${JSON.stringify(lang.replaceAll("-", "_"))}\n}\n`,
  open: openArb,
});
