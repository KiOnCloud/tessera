import {
  Composer,
  type CST,
  type Document,
  isAlias,
  isMap,
  isScalar,
  isSeq,
  type Pair,
  Parser,
  type Range,
  type Scalar,
  type YAMLMap,
} from "yaml";
import { Unholdable } from "./file-format";
import { applyEdits, type Edit, escapeUnits, failAt, lineEndAfter, newlineOf } from "./text-edits";
import type {
  FreshValue,
  GroupChange,
  Insertion,
  ListNode,
  TextTree,
  TreeMember,
  TreeNode,
} from "./text-tree";

const MAX_DEPTH = 64;
const MAX_NODES = 200_000;
const MAX_KEY_LENGTH = 1000;
const MERGE_KEY = "<<";
const WORDS_OF_OTHER_TYPES = /^(?:y|n|yes|no|on|off|true|false|null)$/i;
const PLAIN_TEXT = /^\p{L}(?:[^\p{C}\p{Zl}\p{Zp}:#\\[\]{},"]|:(?=[^\s\p{C}])|(?<=[^\s])#)*$/u;
const UNSAFE_IN_QUOTES = /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}\p{Cn}]/gu;

type Place = {
  range: Range;
  style: string | undefined;
  isFlow: boolean;
  anchor: string | undefined;
  alias: string | undefined;
};

type MemberPlace = { keyStart: number; end: number };

const isPlainSafe = (text: string) =>
  PLAIN_TEXT.test(text) && !/[\s:]$/.test(text) && !WORDS_OF_OTHER_TYPES.test(text);

const doubleQuoted = (text: string) =>
  JSON.stringify(text).replace(UNSAFE_IN_QUOTES, escapeUnits("\\u"));

const singleQuoted = (text: string) => `'${text.replaceAll("'", "''")}'`;

function blockScalar(written: string, text: string, newline: string): string | null {
  const header = /^[|>][-+]?([ \t]+#[^\r\n]*)?\r?\n/.exec(written);
  const indent = /\n([ ]+)\S/.exec(written)?.[1];
  const body = text.replace(/(?<!\n)\n+$/, "");
  const ending = text.slice(body.length);
  if (header === null || indent === undefined || body === "" || /^\s/.test(body)) return null;
  if (/[^\P{C}\n]|[\p{Zl}\p{Zp}]/u.test(body) || ending.length > 1) return null;
  const chomping = ending === "" ? "-" : "";
  const lines = body.split("\n").map((line) => (line === "" ? "" : indent + line));
  return `|${chomping}${header[1] ?? ""}${newline}${lines.join(newline)}${newline}`;
}

function scalarText(text: string, style: string | undefined): string {
  if (style === "QUOTE_SINGLE" && !/[\p{C}\p{Zl}\p{Zp}]/u.test(text)) return singleQuoted(text);
  if (style !== "QUOTE_DOUBLE" && style !== "QUOTE_SINGLE" && isPlainSafe(text)) return text;
  return doubleQuoted(text);
}

export const yamlKey = (name: string) => scalarText(name, undefined);

export function checkYamlKey(name: string): void {
  if (yamlKey(name).length > MAX_KEY_LENGTH) {
    throw new Unholdable("has a name that is longer than the 1,024 characters of a YAML key");
  }
}

function* untilMistake(source: string): Generator<CST.Token> {
  for (const token of new Parser().parse(source)) {
    if (token.type === "error") failAt(source, token.offset, yamlReason("", token.message));
    yield token;
  }
}

function parseYaml(source: string): Document.Parsed {
  const composer = new Composer({
    prettyErrors: false,
    logLevel: "silent",
    stringKeys: true,
    uniqueKeys: false,
  });
  const [document, another] = composer.compose(untilMistake(source), true, source.length);
  if (document === undefined) return failAt(source, 0, "the file holds no YAML document.");
  const [error] = document.errors;
  if (error !== undefined) failAt(source, error.pos[0], yamlReason(error.code, error.message));
  if (another !== undefined) {
    failAt(source, another.range[0], "the file holds more than one YAML document. Keep one.");
  }
  return document as Document.Parsed;
}

function yamlReason(code: string, message: string): string {
  if (code === "NON_STRING_KEY") return "a key must be text.";
  if (code === "TAB_AS_INDENT") return "lines must be indented with spaces, not with tabs.";
  const [firstLine] = message.split("\n");
  return `this is not valid YAML. ${firstLine ?? ""}`.trim();
}

const rangeOf = (node: { range?: Range | null | undefined } | null | undefined): Range =>
  node?.range ?? [0, 0, 0];

function columnOf(source: string, at: number): number {
  return source.slice(source.lastIndexOf("\n", at - 1) + 1, at).replace("\uFEFF", "").length;
}

export function readYamlTree(source: string): TextTree {
  const document = parseYaml(source);
  const places = new Map<TreeNode, Place>();
  const memberPlaces = new Map<TreeMember, MemberPlace>();
  const usedAnchors = new Map<string, { range: Range; text: string }[]>();
  const anchored = new Map<string, unknown>();
  let aliasDepth = 0;
  let count = 0;
  let unit = "";
  let freshStyle: string | undefined;

  const endOfValue = (value: unknown, fallback: number): number => {
    if (isMap(value) && value.flow !== true) {
      const last = value.items.at(-1);
      if (last !== undefined) return endOfPair(last);
    }
    if (isSeq(value) && value.flow !== true) {
      const last = value.items.at(-1);
      if (last !== undefined) return endOfValue(last, fallback);
    }
    const [, end] = rangeOf(value as Scalar);
    return Math.max(end, fallback);
  };
  const endOfPair = (pair: Pair): number => endOfValue(pair.value, rangeOf(pair.key as Scalar)[1]);

  const remember = (node: TreeNode, value: unknown, alias?: string): TreeNode => {
    const scalar = value as Scalar & { flow?: boolean; anchor?: string };
    places.set(node, {
      range: rangeOf(scalar),
      style: scalar?.type,
      isFlow: scalar?.flow === true,
      anchor: scalar?.anchor,
      alias,
    });
    return node;
  };

  const noteAnchor = (value: unknown) => {
    const anchor = (value as Scalar | null)?.anchor;
    if (anchor !== undefined && aliasDepth === 0) anchored.set(anchor, value);
  };

  const visit = (value: unknown, depth: number, shared: string | undefined): TreeNode => {
    if (depth > MAX_DEPTH) {
      failAt(
        source,
        rangeOf(value as Scalar)[0],
        `the file nests more than ${MAX_DEPTH} levels deep.`,
      );
    }
    if (++count > MAX_NODES) {
      failAt(source, rangeOf(value as Scalar)[0], "the file holds too many values. Split it.");
    }
    if (isAlias(value)) {
      const name = value.source;
      aliasDepth++;
      const node = visit(anchored.get(name), depth + 1, name);
      aliasDepth--;
      if (node.kind === "text") {
        const own: TreeNode = { kind: "text", text: node.text };
        const uses = usedAnchors.get(name) ?? [];
        uses.push({ range: rangeOf(value), text: node.text });
        usedAnchors.set(name, uses);
        return remember(own, value, name);
      }
      if (!usedAnchors.has(name)) usedAnchors.set(name, []);
      return node;
    }
    noteAnchor(value);
    const node = contentOf(value, depth, shared);
    return remember(node, value);
  };

  function contentOf(value: unknown, depth: number, shared: string | undefined): TreeNode {
    const mark = shared === undefined ? {} : { shared };
    if (isMap(value)) return { kind: "group", members: membersOf(value, depth, shared), ...mark };
    if (isSeq(value)) {
      const items = value.items.map((item) => visit(item, depth + 1, shared));
      return { kind: "list", items, ...mark };
    }
    if (!isScalar(value) || value.value === null) return { kind: "empty" };
    if (typeof value.value !== "string") return { kind: "other", why: "is not text" };
    freshStyle ??= value.type === "QUOTE_SINGLE" ? "QUOTE_SINGLE" : value.type;
    return { kind: "text", text: value.value };
  }

  const inheritedMembers = (value: unknown, depth: number): TreeMember[] => {
    const sources = isSeq(value) ? value.items : [value];
    return sources.flatMap((item) => {
      const node = visit(item, depth + 1, undefined);
      if (node.kind !== "group") return [];
      return node.members.map((member) => ({ ...member, inherited: true }));
    });
  };

  const membersOf = (map: YAMLMap, depth: number, shared: string | undefined): TreeMember[] => {
    const own: TreeMember[] = [];
    const inherited: TreeMember[] = [];
    const seen = new Set<string>();
    for (const pair of map.items) {
      const key = pair.key as Scalar;
      const name = String(key.value ?? "");
      if (seen.has(name)) {
        failAt(source, rangeOf(key)[0], "this key appears more than once. Keep one of them.");
      }
      seen.add(name);
      noteAnchor(key);
      if (name === MERGE_KEY && !isScalar(pair.value)) {
        inherited.push(...inheritedMembers(pair.value, depth));
        continue;
      }
      const value = pair.value ?? null;
      if (isMap(value) && value.flow !== true && map.flow !== true && unit === "") {
        const deeper = columnOf(source, rangeOf(value)[0]) - columnOf(source, rangeOf(key)[0]);
        if (deeper > 0) unit = " ".repeat(deeper);
      }
      const member: TreeMember = { name, value: visit(value, depth + 1, shared) };
      if (value === null) remember(member.value, { range: [rangeOf(key)[1], rangeOf(key)[1], 0] });
      memberPlaces.set(member, { keyStart: rangeOf(key)[0], end: endOfPair(pair) });
      own.push(member);
    }
    const names = new Set(own.map((member) => member.name));
    for (const member of inherited) {
      if (names.has(member.name)) continue;
      names.add(member.name);
      own.push(member);
    }
    return own;
  };

  const markShared = (node: TreeNode, anchor: string): void => {
    if (node.kind === "group") {
      node.shared = anchor;
      for (const member of node.members) markShared(member.value, anchor);
    } else if (node.kind === "list") {
      node.shared = anchor;
      for (const item of node.items) markShared(item, anchor);
    }
  };

  const { contents } = document;
  if (contents !== null && !isMap(contents) && !(isScalar(contents) && contents.value === null)) {
    failAt(source, rangeOf(contents)[0], "the file must hold keys with their texts.");
  }
  const rootNode = visit(contents, 0, undefined);
  for (const [node, { anchor }] of places) {
    if (anchor !== undefined && usedAnchors.has(anchor)) markShared(node, anchor);
  }
  const root =
    rootNode.kind === "group" ? rootNode : ({ kind: "group", members: [] } satisfies TreeNode);
  const newline = newlineOf(source);

  const freshLines = (name: string, value: FreshValue, indent: string): string =>
    `${indent}${yamlKey(name)}:${freshBlock(value, indent)}`;
  const freshBlock = (value: FreshValue, indent: string): string => {
    const inner = indent + (unit || "  ");
    if (value === null) return " ~";
    if (typeof value === "string") return ` ${scalarText(value, freshStyle)}`;
    if ("group" in value) {
      return value.group.map(([name, item]) => newline + freshLines(name, item, inner)).join("");
    }
    return value.list.map((item) => `${newline}${inner}-${freshItem(item, inner)}`).join("");
  };
  const freshItem = (value: FreshValue, indent: string): string =>
    value === null || typeof value === "string"
      ? freshBlock(value, indent)
      : ` ${freshFlow(value)}`;
  const freshFlow = (value: FreshValue): string => {
    if (value === null) return "~";
    if (typeof value === "string") return doubleQuoted(value);
    return "group" in value
      ? `{ ${value.group.map(([name, item]) => `${doubleQuoted(name)}: ${freshFlow(item)}`).join(", ")} }`
      : `[${value.list.map(freshFlow).join(", ")}]`;
  };

  const linesAt = (at: number, lines: string): Edit => {
    const start = source.charAt(at - 1) === "\n" ? at : lineEndAfter(source, at);
    const isOpenEnded = start === source.length && start > 0 && source.charAt(start - 1) !== "\n";
    const isOnlyBom = source === "\uFEFF";
    return {
      start,
      end: start,
      text: isOpenEnded && !isOnlyBom ? newline + lines : lines + newline,
    };
  };

  const refuseIfUsedElsewhere = (place: Place | undefined) => {
    if (place?.anchor !== undefined && usedAnchors.has(place.anchor)) {
      throw new Unholdable(`is also used elsewhere in the file as *${place.anchor}`);
    }
  };

  const removalEdits = (
    members: readonly TreeMember[],
    removed: ReadonlySet<TreeMember>,
    isFlow: boolean,
  ) =>
    members.flatMap((member, index): Edit[] => {
      const place = memberPlaces.get(member);
      if (!removed.has(member) || place === undefined) return [];
      refuseIfUsedElsewhere(places.get(member.value));
      if (!isFlow) {
        const lineStart = source.lastIndexOf("\n", place.keyStart - 1) + 1;
        if (source.slice(lineStart, place.keyStart).replace("\uFEFF", "").trim() !== "") {
          throw new Unholdable("shares its line with something else in the file");
        }
        const start = source.startsWith("\uFEFF", lineStart) ? lineStart + 1 : lineStart;
        const end =
          source.charAt(place.end - 1) === "\n" ? place.end : lineEndAfter(source, place.end);
        return [{ start, end, text: "" }];
      }
      const isFirst = members.slice(0, index).every((earlier) => removed.has(earlier));
      const previous = memberPlaces.get(members[index - 1] ?? member);
      const next = memberPlaces.get(members[index + 1] ?? member);
      return isFirst
        ? [
            {
              start: place.keyStart,
              end: next === place ? place.end : (next?.keyStart ?? place.end),
              text: "",
            },
          ]
        : [{ start: previous?.end ?? place.keyStart, end: place.end, text: "" }];
    });

  const additionEdits = (group: GroupChange["group"], added: readonly Insertion[]): Edit[] => {
    if (added.length === 0) return [];
    const place = places.get(group);
    const range = place?.range ?? [source.length, source.length, source.length];
    if (group.kind === "empty") {
      const indent = " ".repeat(lineColumn(range[0])) + (unit || "  ");
      const lines = added.map(({ name, value }) => freshLines(name, value, indent)).join(newline);
      const isBare = range[0] === range[1];
      const start = source.slice(0, range[0]).trimEnd().length;
      const edits = isBare ? [] : [{ start, end: range[1], text: "" }];
      return [...edits, linesAt(range[1], lines)];
    }
    const own = group.members.filter((member) => memberPlaces.has(member));
    const last = own.at(-1);
    if (place?.isFlow) {
      const written = added.map(({ name, value }) => `${doubleQuoted(name)}: ${freshFlow(value)}`);
      const end = last === undefined ? undefined : memberPlaces.get(last)?.end;
      return end === undefined
        ? [{ start: range[0], end: range[1], text: `{ ${written.join(", ")} }` }]
        : [{ start: end, end, text: `, ${written.join(", ")}` }];
    }
    if (last === undefined) {
      const lines = added.map(({ name, value }) => freshLines(name, value, "")).join(newline);
      return [linesAt(source.length, lines)];
    }
    const indent = " ".repeat(columnOf(source, memberPlaces.get(last)?.keyStart ?? 0));
    return added.map(({ name, value, after }) => {
      const anchor = memberPlaces.get(after ?? last) ?? memberPlaces.get(last);
      return linesAt(anchor?.end ?? source.length, freshLines(name, value, indent));
    });
  };

  const lineColumn = (at: number) => {
    const start = source.lastIndexOf("\n", at - 1) + 1;
    return /^\uFEFF?( *)/.exec(source.slice(start, at))?.[1]?.length ?? 0;
  };

  const textEdit = (node: TreeNode, text: string): Edit => {
    const place = places.get(node);
    const [start, end] = place?.range ?? [0, 0];
    const style = place?.alias === undefined ? place?.style : freshStyle;
    const written = source.slice(start, end);
    if (style === "BLOCK_LITERAL" || style === "BLOCK_FOLDED") {
      const block = blockScalar(written, text, newline);
      if (block !== null) return { start, end, text: block };
      const ending = /\r?\n$/.exec(written)?.[0] ?? "";
      return { start, end, text: doubleQuoted(text) + ending };
    }
    const isBare = start === end;
    return {
      start,
      end,
      text: (isBare ? " " : "") + scalarText(text, place?.isFlow ? "QUOTE_DOUBLE" : style),
    };
  };

  const appendEdit = (list: ListNode, items: readonly FreshValue[]): Edit => {
    const place = places.get(list);
    const [start, end] = place?.range ?? [0, 0];
    if (place?.isFlow) {
      const at = source.lastIndexOf("]", end);
      const before = list.items.length === 0 ? "" : ", ";
      return { start: at, end: at, text: before + items.map(freshFlow).join(", ") };
    }
    const indent = " ".repeat(columnOf(source, start));
    const lastItem = list.items.at(-1);
    const at = (lastItem && places.get(lastItem)?.range[1]) ?? end;
    return linesAt(at, items.map((item) => `${indent}-${freshItem(item, indent)}`).join(newline));
  };

  return {
    root,
    write({ texts, groups, appended }) {
      const edits: Edit[] = [];
      const replaced = new Set<number>();
      for (const [node, text] of texts) {
        const edit = textEdit(node, text);
        replaced.add(edit.start);
        edits.push(edit);
      }
      for (const node of texts.keys()) {
        const anchor = places.get(node)?.anchor;
        for (const use of anchor === undefined ? [] : (usedAnchors.get(anchor) ?? [])) {
          const [start, end] = use.range;
          if (!replaced.has(start)) edits.push({ start, end, text: doubleQuoted(use.text) });
        }
      }
      const columnIn = (node: TreeNode) => columnOf(source, places.get(node)?.range[0] ?? 0);
      for (const [list, items] of [...appended].sort(([a], [b]) => columnIn(b) - columnIn(a))) {
        edits.push(appendEdit(list, items));
      }
      const innerFirst = [...groups].sort((a, b) => columnIn(b.group) - columnIn(a.group));
      for (const { group, removed, added } of innerFirst) {
        const isFlow = places.get(group)?.isFlow ?? false;
        if (group.kind === "group") edits.push(...removalEdits(group.members, removed, isFlow));
        edits.push(...additionEdits(group, added));
      }
      return applyEdits(source, edits);
    },
  };
}
