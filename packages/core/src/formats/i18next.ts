import { defineTextFormat, hasExtension, Unholdable } from "./file-format";
import { nestedOptionsOf } from "./json-file-adapters";
import { type LocatedJson, readLocatedJson } from "./json-text";
import { readJsonRoot, readJsonTree } from "./json-tree";
import { canonicalNested, editNestedTexts, type PluralNotation } from "./nested-texts";
import { isBranching, type Part, variableOf } from "./plurals";

const PLACEHOLDER = /\{\{\s*([\p{L}_][\p{L}\p{N}_]*(?:\s*,\s*number)?)\s*\}\}/gu;
const HOLDABLE_ARGUMENT = /^[\p{L}_][\p{L}\p{N}_]*(?:\s*,\s*number)?$/u;
const PLACEHOLDER_SIGN = /\{\{[^{}]+\}\}/;
const NESTING = /\$t\(/;
const PLURAL_ENDING = /^([\s\S]+)_(zero|one|two|few|many|other)$/;

const notation: PluralNotation = {
  style: { zeroMeansExactlyZero: true, needsEveryCategory: true, takesOrdinals: true },
  placement: "names",

  read(text) {
    const parts: Part[] = [];
    let at = 0;
    for (const found of text.matchAll(PLACEHOLDER)) {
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
        if (part.kind === "count") return "{{count}}";
        if (!HOLDABLE_ARGUMENT.test(part.source)) {
          throw new Unholdable(`has {${part.source}}, which i18next writes in another way`);
        }
        return `{{${part.source}}}`;
      })
      .join("");
  },
};

type Signs = { ofPlurals: boolean; ofPlaceholders: boolean };

function readSigns(node: LocatedJson): Signs {
  if (node.type === "string") {
    return {
      ofPlurals: NESTING.test(node.value),
      ofPlaceholders: PLACEHOLDER_SIGN.test(node.value) && !isBranching(node.value),
    };
  }
  if (node.type === "literal") return { ofPlurals: false, ofPlaceholders: false };
  const inner = (
    node.type === "array" ? node.items : node.members.map((member) => member.value)
  ).map(readSigns);
  return {
    ofPlurals: inner.some((signs) => signs.ofPlurals) || hasPluralNames(node),
    ofPlaceholders: inner.some((signs) => signs.ofPlaceholders),
  };
}

function hasPluralNames(node: LocatedJson): boolean {
  if (node.type !== "object") return false;
  const names = new Set(
    node.members.filter(({ value }) => value.type === "string").map(({ name }) => name),
  );
  return [...names].some((name) => {
    const [, stem, category] = PLURAL_ENDING.exec(name) ?? [];
    return stem !== undefined && category !== "other" && names.has(`${stem}_other`);
  });
}

const isFlatWithPaths = (node: LocatedJson) =>
  node.type === "object" &&
  node.members.some(({ name }) => name.includes(".")) &&
  node.members.every(({ value }) => value.type === "string");

export const i18next = defineTextFormat({
  id: "i18next",
  extension: "json",
  escapesSurrogates: true,
  detect(text, filename) {
    if (hasExtension(filename, "arb", "xcstrings")) return false;
    const root = readLocatedJson(text);
    if (root.type !== "object") return false;
    const { ofPlurals, ofPlaceholders } = readSigns(root);
    return ofPlurals || (ofPlaceholders && !isFlatWithPaths(root));
  },
  blank: () => "{}\n",
  open(text, options) {
    readJsonRoot(text);
    return editNestedTexts(
      readJsonTree(text),
      { isFlat: false, hasLists: true, plurals: notation },
      nestedOptionsOf(options),
    );
  },
  plurals: {
    canonical: (text, lang) => canonicalNested(notation, text, lang),
    variableOf,
  },
});
