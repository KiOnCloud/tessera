import {
  defineTextFormat,
  hasExtension,
  hasNoTellingExtension,
  sameLanguage,
  Unholdable,
} from "./file-format";
import { nestedOptionsOf } from "./json-file-adapters";
import { canonicalNested, editNestedTexts, type PluralNotation } from "./nested-texts";
import { type Part, variableOf } from "./plurals";
import type { GroupNode, TreeMember } from "./text-tree";
import { type FileAdapter, FormatError, type FormatId } from "./types";
import { checkYamlKey, readYamlTree, yamlKey } from "./yaml-tree";

const RAILS_PLACEHOLDER = /%\{(\w+)\}/g;
const LANGUAGE_TAG = /^[a-z]{2}(?:[-_](?:[a-z]{4}|[a-z]{2}|\d{3}))*$/i;
const SIMPLE_NAME = /^\w+$/;

const mayBeYaml = (root: GroupNode, filename: string) =>
  hasExtension(filename, "yaml", "yml") ||
  (hasNoTellingExtension(filename) && root.members.length > 0);

const isGroup = ({ value }: TreeMember) => value.kind === "group" || value.kind === "empty";

const isKnownLanguage = (tag: string) => {
  if (!LANGUAGE_TAG.test(tag)) return false;
  const [language] = tag.toLowerCase().split(/[-_]/);
  const names = new Intl.DisplayNames(["en"], { type: "language", fallback: "none" });
  return language !== undefined && names.of(language) !== undefined;
};

const looksLikeRails = (root: GroupNode) =>
  root.members.length > 0 &&
  root.members.every((member) => isGroup(member) && isKnownLanguage(member.name));

const looksFlat = (root: GroupNode) =>
  root.members.some(({ name }) => name.includes(".")) &&
  root.members.every(({ value }) => value.kind === "text");

function plainYaml(id: FormatId, isFlat: boolean): FileAdapter {
  return defineTextFormat({
    id,
    extension: "yaml",
    escapesSurrogates: true,
    detect(text, filename) {
      const { root } = readYamlTree(text);
      return mayBeYaml(root, filename) && (!isFlat || looksFlat(root));
    },
    blank: () => "",
    open: (text, options) =>
      editNestedTexts(
        readYamlTree(text),
        { isFlat, hasLists: !isFlat, plurals: null, checkKey: checkYamlKey },
        nestedOptionsOf(options),
      ),
  });
}

export const yaml = plainYaml("yaml", false);
export const yamlFlat = plainYaml("yaml-flat", true);

const railsNotation: PluralNotation = {
  style: { zeroMeansExactlyZero: true, needsEveryCategory: true, takesOrdinals: false },
  placement: "group",

  read(text) {
    const parts: Part[] = [];
    let at = 0;
    for (const found of text.matchAll(RAILS_PLACEHOLDER)) {
      const source = found[1] ?? "";
      if (found.index > at) parts.push({ kind: "text", value: text.slice(at, found.index) });
      parts.push(source === "count" ? { kind: "count" } : { kind: "argument", source });
      at = found.index + found[0].length;
    }
    if (at < text.length) parts.push({ kind: "text", value: text.slice(at) });
    return parts;
  },

  write(parts) {
    return parts
      .map((part) => {
        if (part.kind === "text") return part.value;
        if (part.kind === "count") return "%{count}";
        if (!SIMPLE_NAME.test(part.source)) {
          throw new Unholdable(`has {${part.source}}, which Rails writes in another way`);
        }
        return `%{${part.source}}`;
      })
      .join("");
  },
};

const languageMember = (root: GroupNode, lang: string) =>
  root.members.find((member) => sameLanguage(member.name, lang));

export const yamlRails = defineTextFormat({
  id: "yaml-rails",
  extension: "yml",
  multilingual: true,
  escapesSurrogates: true,
  detect(text, filename) {
    const { root } = readYamlTree(text);
    return mayBeYaml(root, filename) && looksLikeRails(root);
  },
  languages: (text) => readYamlTree(text).root.members.map((member) => member.name),
  blank: ({ lang }) => `${yamlKey(lang)}:\n`,
  open(text, options) {
    let tree = readYamlTree(text);
    if (languageMember(tree.root, options.lang) === undefined) {
      const language = { name: options.lang, value: null };
      tree = readYamlTree(
        tree.write({
          texts: new Map(),
          appended: new Map(),
          groups: [{ group: tree.root, removed: new Set(), added: [language] }],
        }),
      );
    }
    const member = languageMember(tree.root, options.lang);
    if (member === undefined || (member.value.kind !== "group" && member.value.kind !== "empty")) {
      throw new FormatError(`"${options.lang}" holds no group of texts in this file.`);
    }
    return editNestedTexts(
      tree,
      { isFlat: false, hasLists: true, plurals: railsNotation, checkKey: checkYamlKey },
      nestedOptionsOf(options),
      { root: member.value, holder: { member, group: tree.root } },
    );
  },
  plurals: {
    canonical: (text, lang) => canonicalNested(railsNotation, text, lang),
    variableOf,
  },
});
