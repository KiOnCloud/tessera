import { type LocatedJson, type LocatedJsonMember, readLocatedJson } from "./json-text";
import {
  applyEdits,
  type Edit,
  escapeUnits,
  indentBefore,
  isAsciiOnly,
  lineIndentAt,
  NOT_ASCII,
  newlineOf,
} from "./text-edits";
import type {
  FreshValue,
  GroupChange,
  GroupNode,
  ListNode,
  TextTree,
  TreeMember,
  TreeNode,
} from "./text-tree";
import { FormatError } from "./types";

type JsonStyle = {
  newline: string;
  unit: string;
  isPretty: boolean;
  colon: string;
  escapesUnicode: boolean;
};

function styleOf(source: string, root: LocatedJson): JsonStyle {
  const first = root.type === "object" ? root.members[0] : undefined;
  const indent = first === undefined ? "  " : indentBefore(source, first.start);
  const colon = first === undefined ? ": " : source.slice(first.nameEnd, first.value.start);
  return {
    newline: newlineOf(source),
    unit: indent === null || indent === "" ? "  " : indent,
    isPretty: indent !== null,
    colon: /[\r\n]/.test(colon) ? ": " : colon,
    escapesUnicode: /\\u[0-9a-fA-F]{4}/.test(source) && isAsciiOnly(source),
  };
}

function positionOf(
  members: readonly LocatedJsonMember[],
  after: LocatedJsonMember | "start" | undefined,
): number {
  if (after === "start") return -1;
  return after === undefined ? members.length - 1 : members.indexOf(after);
}

export type NewJsonMember = {
  name: string;
  value: FreshValue;
  after?: LocatedJsonMember | "start" | undefined;
};

export function jsonWriter(source: string, root: LocatedJson) {
  const style = styleOf(source, root);

  const text = (value: string) => {
    const written = JSON.stringify(value);
    return style.escapesUnicode ? written.replace(NOT_ASCII, escapeUnits("\\u")) : written;
  };
  const wrap = (open: string, close: string, parts: string[], indent: string): string => {
    if (parts.length === 0) return open + close;
    if (!style.isPretty) return open + parts.join(",") + close;
    const inner = style.newline + indent + style.unit;
    return open + inner + parts.join(`,${inner}`) + style.newline + indent + close;
  };
  const member = (name: string, value: FreshValue, indent: string): string =>
    text(name) + style.colon + fresh(value, indent);
  function fresh(value: FreshValue, indent: string): string {
    if (value === null) return "null";
    if (typeof value === "string") return text(value);
    const inner = indent + style.unit;
    return "group" in value
      ? wrap(
          "{",
          "}",
          value.group.map(([name, item]) => member(name, item, inner)),
          indent,
        )
      : wrap(
          "[",
          "]",
          value.list.map((item) => fresh(item, inner)),
          indent,
        );
  }

  const separatorBefore = (at: number, previousEnd: number) => {
    const between = source.slice(previousEnd, at);
    return between.slice(between.indexOf(",") + 1);
  };

  const memberEdits = (
    object: Extract<LocatedJson, { type: "object" }>,
    removed: ReadonlySet<LocatedJsonMember>,
    added: readonly NewJsonMember[],
  ): Edit[] => {
    const { members } = object;
    const kept = members.filter((candidate) => !removed.has(candidate));
    const [first, second] = members;
    const last = members.at(-1);
    if (first === undefined || last === undefined || kept.length === 0) {
      const indent = lineIndentAt(source, object.start);
      const written = added.map(({ name, value }) => member(name, value, indent + style.unit));
      return [{ start: object.start, end: object.end, text: wrap("{", "}", written, indent) }];
    }
    const edits: Edit[] = [];
    let hasKeptBefore = false;
    members.forEach((candidate, index) => {
      if (!removed.has(candidate)) {
        hasKeptBefore = true;
        return;
      }
      edits.push(
        hasKeptBefore
          ? { start: members[index - 1]?.end ?? 0, end: candidate.end, text: "" }
          : { start: candidate.start, end: members[index + 1]?.start ?? candidate.end, text: "" },
      );
    });
    const separator =
      second === undefined
        ? source.slice(object.start + 1, first.start)
        : separatorBefore(second.start, first.end);
    const indent = indentBefore(source, first.start) ?? lineIndentAt(source, first.start);
    for (const { name, value, after } of added) {
      const limit = positionOf(members, after);
      const anchor = members.slice(0, limit + 1).findLast((candidate) => !removed.has(candidate));
      const written = member(name, value, indent);
      if (anchor === undefined) {
        const start = kept[0]?.start ?? first.start;
        edits.push({ start, end: start, text: `${written},${separator}` });
      } else {
        edits.push({ start: anchor.end, end: anchor.end, text: `,${separator}${written}` });
      }
    }
    return edits;
  };

  const itemEdits = (
    array: Extract<LocatedJson, { type: "array" }>,
    added: readonly FreshValue[],
  ): Edit[] => {
    const first = array.items[0];
    const last = array.items.at(-1);
    const indent = lineIndentAt(source, array.start);
    if (first === undefined || last === undefined) {
      const written = added.map((item) => fresh(item, indent + style.unit));
      return [{ start: array.start, end: array.end, text: wrap("[", "]", written, indent) }];
    }
    const second = array.items[1];
    const separator =
      second === undefined
        ? source.slice(array.start + 1, first.start) || " "
        : separatorBefore(second.start, first.end);
    const text = added.map((item) => `,${separator}${fresh(item, indent + style.unit)}`).join("");
    return [{ start: last.end, end: last.end, text }];
  };

  return { text, fresh, memberEdits, itemEdits };
}

export function readJsonRoot(source: string): Extract<LocatedJson, { type: "object" }> {
  const root = readLocatedJson(source);
  if (root.type !== "object") {
    throw new FormatError("The file must be one JSON object with the keys inside it.");
  }
  return root;
}

export function readJsonTree(source: string): TextTree {
  const located = readJsonRoot(source);
  const places = new Map<TreeNode, LocatedJson>();
  const memberPlaces = new Map<TreeMember, LocatedJsonMember>();

  const nodeOf = (json: LocatedJson): TreeNode => {
    const node = contentOf(json);
    places.set(node, json);
    return node;
  };
  const groupOf = (json: Extract<LocatedJson, { type: "object" }>): GroupNode => ({
    kind: "group",
    members: json.members.map((place) => {
      const member: TreeMember = { name: place.name, value: nodeOf(place.value) };
      memberPlaces.set(member, place);
      return member;
    }),
  });
  function contentOf(json: LocatedJson): TreeNode {
    if (json.type === "string") return { kind: "text", text: json.value };
    if (json.type === "object") return groupOf(json);
    if (json.type === "array") return { kind: "list", items: json.items.map(nodeOf) };
    return json.raw === "null" ? { kind: "empty" } : { kind: "other", why: "is not text" };
  }

  const root = groupOf(located);
  places.set(root, located);
  const placeOf = (node: TreeNode): LocatedJson => places.get(node) ?? located;

  return {
    root,
    write({ texts, groups, appended }) {
      const writer = jsonWriter(source, located);
      const edits: Edit[] = [];
      for (const [node, text] of texts) {
        const { start, end } = placeOf(node);
        edits.push({ start, end, text: writer.text(text) });
      }
      const groupEdits = ({ group, removed, added }: GroupChange): Edit[] => {
        const place = placeOf(group);
        if (place.type !== "object") {
          const members = added.map(({ name, value }) => [name, value] as const);
          const indent = lineIndentAt(source, place.start);
          return [
            { start: place.start, end: place.end, text: writer.fresh({ group: members }, indent) },
          ];
        }
        const removedPlaces = [...removed].flatMap((member) => memberPlaces.get(member) ?? []);
        return writer.memberEdits(
          place,
          new Set(removedPlaces),
          added.map(({ name, value, after }) => ({
            name,
            value,
            after: after === undefined ? undefined : memberPlaces.get(after),
          })),
        );
      };
      edits.push(...groups.flatMap(groupEdits));
      for (const [list, items] of appended) {
        const place = placeOf(list as ListNode);
        if (place.type === "array") edits.push(...writer.itemEdits(place, items));
      }
      return applyEdits(source, edits);
    },
  };
}
