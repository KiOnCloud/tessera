import {
  type AppleFormat,
  appleFromMessage,
  comparedApple,
  keepValueOrder,
  messageFromApple,
  numberTypeOf,
  ONE_TEXT_FOR_EVERY_NUMBER,
} from "./apple-plurals";
import {
  defineTextFormat,
  type FileEditor,
  hasExtension,
  leftOut,
  type OpenOptions,
  reasonOf,
  sourceTextsOf,
  Unholdable,
} from "./file-format";
import { byCategory, type Category, categoriesOf, isBranching, isCategory } from "./plurals";
import { comparableForms, exactForms } from "./printf-plurals";
import { applyEdits, type Edit, failAt, newlineOf, removeWithItsLine } from "./text-edits";
import type { Entry, FormatLoss } from "./types";
import {
  appendEdits,
  childElements,
  commentAbove,
  commentText,
  escapeXml,
  indentInside,
  isPlainContent,
  readXml,
  setContentEdit,
  textContent,
  writeComment,
  type XmlElement,
} from "./xml";

const FORMAT_KEY = "NSStringLocalizedFormatKey";
const RULE_KEY = "NSStringFormatSpecTypeKey";
const PLURAL_RULE = "NSStringPluralRuleType";
const TYPE_KEY = "NSStringFormatValueTypeKey";
const UNIT = "\t";

const NEW_FILE = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
</dict>
</plist>
`;

type Member = { key: XmlElement; value: XmlElement };
type Dictionary = ReadonlyMap<string, Member>;
type Unit = { member: Member; apple: AppleFormat; members: Dictionary };
type Tree = readonly (readonly [key: string, value: string | Tree])[];

function readDictionary(source: string, element: XmlElement): Dictionary {
  const members = new Map<string, Member>();
  const children = childElements(element);
  for (let index = 0; index < children.length; index += 2) {
    const key = children[index];
    const value = children[index + 1];
    if (key === undefined) continue;
    if (key.name !== "key" || value === undefined) {
      failAt(source, key.start, "a <dict> must hold pairs of a <key> and its value.");
    }
    const name = textContent(key);
    if (members.has(name)) {
      failAt(source, key.start, `the key "${name}" appears more than once. Keep one of them.`);
    }
    members.set(name, { key, value });
  }
  return members;
}

function plainString(member: Member | undefined): string | undefined {
  return member !== undefined && isPlainContent(member.value)
    ? textContent(member.value)
    : undefined;
}

function readApple(source: string, value: XmlElement): { apple: AppleFormat; members: Dictionary } {
  if (value.name !== "dict") throw new Unholdable("is not a plural");
  const members = readDictionary(source, value);
  const format = plainString(members.get(FORMAT_KEY));
  if (format === undefined) throw new Unholdable("differs by width or device, not by a number");
  const variables = new Map<string, { type: string | undefined; forms: Map<Category, string> }>();
  for (const [name, member] of members) {
    if (name === FORMAT_KEY) continue;
    const parts =
      member.value.name === "dict"
        ? readDictionary(source, member.value)
        : new Map<string, Member>();
    if (plainString(parts.get(RULE_KEY)) !== PLURAL_RULE) {
      throw new Unholdable(`has the variable ${name}, which is not a plural`);
    }
    const forms = new Map<Category, string>();
    for (const [part, form] of parts) {
      if (part === RULE_KEY || part === TYPE_KEY) continue;
      if (!isCategory(part))
        throw new Unholdable(`has the form "${part}", which is not a plural form`);
      forms.set(part, plainString(form) ?? "");
    }
    variables.set(name, { type: plainString(parts.get(TYPE_KEY)), forms });
  }
  return { apple: { format, variables }, members };
}

export function appleForText(
  text: string,
  options: { lang: string; sourceLang?: string },
  current: AppleFormat | null,
  sourceText: string | undefined,
): AppleFormat {
  const typeOf = (name: string) => numberTypeOf(current?.variables.get(name));
  const source =
    sourceText === undefined
      ? null
      : appleFromMessage(sourceText, options.sourceLang ?? options.lang, typeOf);
  const reference = current ?? source;
  const wanted = appleFromMessage(text, options.lang, typeOf);
  if (wanted !== null) {
    return reference === null
      ? wanted
      : { ...wanted, format: keepValueOrder(wanted.format, reference.format) };
  }
  const [name, another] = [...(reference?.variables.keys() ?? [])];
  if (name === undefined) {
    throw new Unholdable("is not a plural, and belongs in a .strings file");
  }
  if (another !== undefined) throw new Unholdable("has one text for several numbers");
  return {
    format: `%#@${name}@`,
    variables: new Map([
      [name, { type: typeOf(name) ?? "lld", forms: new Map([["other", text]]) }],
    ]),
  };
}

function openStringsdict(source: string, options: OpenOptions): FileEditor<string> {
  const plist = readXml(source, true);
  const [root] = childElements(plist);
  if (plist.name !== "plist" || root?.name !== "dict") {
    failAt(source, plist.start, "a .stringsdict file must hold a <dict> inside <plist>.");
  }
  const newline = newlineOf(source);
  const indent = indentInside(source, root, UNIT);
  const unit = indent === "" ? UNIT : indent;
  const units = new Map<string, Unit>();
  const closed = new Map<string, string>();
  const entries: Entry[] = [];
  const losses: FormatLoss[] = [];
  for (const [name, member] of readDictionary(source, root)) {
    try {
      const { apple, members } = readApple(source, member.value);
      const text = messageFromApple(apple, options.lang);
      const context = commentText(commentAbove(source, root, member.key));
      units.set(name, { member, apple, members });
      entries.push({ name, text, ...(context === undefined ? {} : { context }) });
    } catch (error) {
      const reason = reasonOf(error);
      closed.set(name, reason);
      losses.push(leftOut(name, reason));
    }
  }
  const sourceTexts = sourceTextsOf(options);
  const edits: Edit[] = [];
  const blocks: string[] = [];

  const lines = (tree: Tree, pad: string): string[] =>
    tree.flatMap(([key, value]) => {
      const name = `${pad}<key>${escapeXml(key, newline)}</key>`;
      return typeof value === "string"
        ? [name, `${pad}<string>${escapeXml(value, newline)}</string>`]
        : [name, `${pad}<dict>`, ...lines(value, pad + unit), `${pad}</dict>`];
    });
  const variableTree = (forms: ReadonlyMap<Category, string>, type: string | undefined): Tree => [
    [RULE_KEY, PLURAL_RULE],
    [TYPE_KEY, type ?? "lld"],
    ...[...forms].sort(([a], [b]) => byCategory(a, b)),
  ];
  const append = (dictionary: XmlElement, tree: Tree) => {
    const inner = indentInside(source, dictionary, unit);
    const block = lines(tree, inner).join(newline).slice(inner.length);
    edits.push(...appendEdits(source, dictionary, [block], inner));
  };
  const removeMember = ({ key, value }: Member) => {
    edits.push(removeWithItsLine(source, key.start, key.end));
    edits.push(removeWithItsLine(source, value.start, value.end));
  };
  const setString = (member: Member | undefined, before: string, after: string) => {
    if (member !== undefined && before !== after) {
      edits.push(setContentEdit(source, member.value, escapeXml(after, newline)));
    }
  };

  return {
    entries,
    losses,
    has: (name) => units.has(name),
    set(name, text) {
      const current = units.get(name);
      if (current === undefined) return undefined;
      const wanted = appleForText(text, options, current.apple, sourceTexts.get(name));
      const needed = categoriesOf(options.lang);
      setString(current.members.get(FORMAT_KEY), current.apple.format, wanted.format);
      for (const [variable, { forms }] of current.apple.variables) {
        const member = current.members.get(variable);
        const next = wanted.variables.get(variable)?.forms;
        if (member === undefined) continue;
        if (next === undefined) {
          removeMember(member);
          continue;
        }
        const parts = readDictionary(source, member.value);
        const other = next.get("other") ?? "";
        for (const [category, form] of forms) {
          const part = parts.get(category);
          const after = next.get(category) ?? (needed.includes(category) ? other : undefined);
          if (part === undefined) continue;
          if (after === undefined) removeMember(part);
          else setString(part, form, after);
        }
        const missing = [...next].filter(([category]) => !forms.has(category));
        if (missing.length > 0) {
          append(
            member.value,
            missing.sort(([a], [b]) => byCategory(a, b)),
          );
        }
      }
      for (const [variable, { type, forms }] of wanted.variables) {
        if (!current.apple.variables.has(variable)) {
          append(current.member.value, [[variable, variableTree(forms, type)]]);
        }
      }
      return isBranching(text) ? undefined : ONE_TEXT_FOR_EVERY_NUMBER;
    },
    add({ name, text, context }) {
      const reason = closed.get(name);
      if (reason !== undefined) throw new Unholdable(reason);
      const wanted = appleForText(text, options, null, sourceTexts.get(name));
      const tree: Tree = [
        [
          name,
          [
            [FORMAT_KEY, wanted.format],
            ...[...wanted.variables].map(
              ([variable, { type, forms }]) => [variable, variableTree(forms, type)] as const,
            ),
          ],
        ],
      ];
      const comment =
        context === undefined ? "" : writeComment(context, newline, indent) + newline + indent;
      blocks.push(comment + lines(tree, indent).join(newline).slice(indent.length));
      return isBranching(text) ? undefined : ONE_TEXT_FOR_EVERY_NUMBER;
    },
    remove(name) {
      const current = units.get(name);
      if (current === undefined) return;
      const comment = commentAbove(source, root, current.member.key);
      if (comment !== null) edits.push(removeWithItsLine(source, comment.start, comment.end));
      removeMember(current.member);
    },
    finish: () => applyEdits(source, [...edits, ...appendEdits(source, root, blocks, indent)]),
  };
}

export const iosStringsdict = defineTextFormat({
  id: "ios-stringsdict",
  extension: "stringsdict",
  keepsContext: true,
  detect(source, filename) {
    const isLikely = hasExtension(filename, "stringsdict") || source.includes(PLURAL_RULE);
    return isLikely && readXml(source, true).name === "plist";
  },
  blank: () => NEW_FILE,
  open: openStringsdict,
  plurals: {
    canonical: (text, lang) => comparedApple(comparableForms, text, lang),
    exact: (text, lang) => comparedApple(exactForms, text, lang),
    variableOf: () => null,
  },
});
