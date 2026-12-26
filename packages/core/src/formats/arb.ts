import {
  type JsonMember,
  readObject,
  readStyle,
  textNode,
  tryReadObject,
  writeJson,
} from "./json-text";
import { type Entry, type FormatAdapter, FormatError, refuseRepeatedNames } from "./types";

const GLOBAL = "@@";
const ATTRIBUTES = "@";
export const LOCALE = "@@locale";

const isGlobal = (name: string) => name.startsWith(GLOBAL);
const isAttributes = (name: string) => name.startsWith(ATTRIBUTES) && !isGlobal(name);
const isMessage = (name: string) => !name.startsWith(ATTRIBUTES);
const isDescription = ([name, value]: JsonMember) =>
  name === "description" && value.type === "string";

function descriptionOf(meta: readonly JsonMember[]): string | undefined {
  for (const [name, value] of meta) {
    if (name === "description" && value.type === "string") return value.value;
  }
  return undefined;
}

function attributesOf(entry: Entry): JsonMember[] | null {
  if (entry.meta === undefined && entry.context === undefined) return null;
  const meta = entry.meta ?? [];
  if (entry.context === undefined) return meta.filter((member) => !isDescription(member));
  const description: JsonMember = ["description", textNode(entry.context)];
  return meta.some(isDescription)
    ? meta.map((member) => (isDescription(member) ? description : member))
    : [description, ...meta];
}

export function localeOf(head: readonly JsonMember[]): string | undefined {
  for (const [name, value] of head) {
    if (name === LOCALE && value.type === "string") return value.value;
  }
  return undefined;
}

export const arb: FormatAdapter = {
  id: "arb",

  detect(text, filename) {
    const members = tryReadObject(text);
    if (members === null) return false;
    if (filename.toLowerCase().endsWith(".arb")) return true;
    const messages = new Set(members.map(([name]) => name).filter(isMessage));
    return members.some(
      ([name, value]) =>
        isGlobal(name) ||
        (isAttributes(name) && value.type === "object" && messages.has(name.slice(1))),
    );
  },

  parse(text) {
    const members = readObject(text);
    const messages = new Set(members.map(([name]) => name).filter(isMessage));
    const attributes = new Map<string, JsonMember[]>();
    for (const [name, value] of members) {
      if (isAttributes(name) && value.type === "object" && messages.has(name.slice(1))) {
        attributes.set(name.slice(1), value.members);
      }
    }

    const head: JsonMember[] = [];
    const tail: JsonMember[] = [];
    const entries: Entry[] = [];
    for (const member of members) {
      const [name, value] = member;
      if (isGlobal(name)) {
        (entries.length === 0 ? head : tail).push(member);
      } else if (isAttributes(name)) {
        if (!attributes.has(name.slice(1)) || value.type !== "object") tail.push(member);
      } else if (value.type !== "string") {
        throw new FormatError(
          `The value of "${name}" is not text. Put it in quotes, or remove it.`,
        );
      } else {
        const meta = attributes.get(name);
        const context = meta === undefined ? undefined : descriptionOf(meta);
        entries.push({
          name,
          text: value.value,
          ...(context === undefined ? {} : { context }),
          ...(meta === undefined ? {} : { meta }),
        });
      }
    }
    refuseRepeatedNames(entries);
    return { entries, layout: { ...readStyle(text), head, tail } };
  },

  serialize(entries, layout) {
    refuseRepeatedNames(entries);
    const members: JsonMember[] = [...layout.head];
    for (const entry of entries) {
      if (!isMessage(entry.name)) {
        throw new FormatError(
          `"${entry.name}" cannot be a key in an ARB file, where names that start with @ are reserved. Rename the key.`,
        );
      }
      members.push([entry.name, textNode(entry.text)]);
      const attributes = attributesOf(entry);
      if (attributes !== null) {
        members.push([`${ATTRIBUTES}${entry.name}`, { type: "object", members: attributes }]);
      }
    }
    members.push(...layout.tail);
    return writeJson(members, layout);
  },
};
