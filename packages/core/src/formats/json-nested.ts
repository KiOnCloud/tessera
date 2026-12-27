import {
  type JsonMember,
  readObject,
  readStyle,
  textNode,
  tryReadObject,
  writeJson,
} from "./json-text";
import { type Entry, type FormatAdapter, FormatError, refuseRepeatedNames } from "./types";

const SEPARATOR = ".";

type Group = { members: JsonMember[]; groups: Map<string, Group>; texts: Set<string> };

const emptyGroup = (): Group => ({ members: [], groups: new Map(), texts: new Set() });

function onlyTextAndGroups(members: readonly JsonMember[]): boolean {
  return members.every(
    ([name, value]) =>
      !name.startsWith("@") &&
      (value.type === "string" || (value.type === "object" && onlyTextAndGroups(value.members))),
  );
}

function flatten(members: readonly JsonMember[], prefix: string, entries: Entry[]): void {
  for (const [segment, value] of members) {
    const name = prefix + segment;
    if (segment.includes(SEPARATOR)) {
      throw new FormatError(
        `The key "${name}" contains a dot, which a nested file uses to separate levels. Import this file as Flat JSON, or rename the key.`,
      );
    }
    if (value.type === "object") {
      flatten(value.members, name + SEPARATOR, entries);
    } else if (value.type === "string") {
      entries.push({ name, text: value.value });
    } else {
      throw new FormatError(`The value of "${name}" is not text. Put it in quotes, or remove it.`);
    }
  }
}

function clash(text: string, group: string): FormatError {
  return new FormatError(
    `"${text}" is a text and also a group of keys such as "${group}", which a nested file cannot hold. Rename one of them, or use Flat JSON.`,
  );
}

function place(root: Group, entry: Entry): void {
  const segments = entry.name.split(SEPARATOR);
  const last = segments.pop() ?? "";
  let group = root;
  let path = "";
  for (const segment of segments) {
    path += segment;
    if (group.texts.has(segment)) throw clash(path, entry.name);
    let child = group.groups.get(segment);
    if (child === undefined) {
      child = emptyGroup();
      group.groups.set(segment, child);
      group.members.push([segment, { type: "object", members: child.members }]);
    }
    group = child;
    path += SEPARATOR;
  }
  if (group.groups.has(last)) throw clash(entry.name, `${entry.name}${SEPARATOR}…`);
  group.texts.add(last);
  group.members.push([last, textNode(entry.text)]);
}

export const jsonNested: FormatAdapter = {
  id: "json-nested",

  detect(text) {
    const members = tryReadObject(text);
    return (
      members !== null &&
      onlyTextAndGroups(members) &&
      members.some(([, value]) => value.type === "object")
    );
  },

  parse(text) {
    const entries: Entry[] = [];
    flatten(readObject(text), "", entries);
    refuseRepeatedNames(entries);
    return { entries, layout: { ...readStyle(text), head: [], tail: [] } };
  },

  serialize(entries, layout) {
    refuseRepeatedNames(entries);
    const root = emptyGroup();
    for (const entry of entries) place(root, entry);
    return writeJson(root.members, layout);
  },
};
