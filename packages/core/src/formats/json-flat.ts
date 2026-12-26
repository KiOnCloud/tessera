import { readObject, readStyle, textNode, tryReadObject, writeJson } from "./json-text";
import { type FormatAdapter, FormatError, refuseRepeatedNames } from "./types";

export const jsonFlat: FormatAdapter = {
  id: "json-flat",

  detect(text) {
    const members = tryReadObject(text);
    return (
      members?.every(([name, value]) => value.type === "string" && !name.startsWith("@")) ?? false
    );
  },

  parse(text) {
    const entries = readObject(text).map(([name, value]) => {
      if (value.type === "object") {
        throw new FormatError(
          `"${name}" holds a group of keys, which a flat file cannot have. Import this file as Nested JSON.`,
        );
      }
      if (value.type !== "string") {
        throw new FormatError(
          `The value of "${name}" is not text. Put it in quotes, or remove it.`,
        );
      }
      return { name, text: value.value };
    });
    refuseRepeatedNames(entries);
    return { entries, layout: { ...readStyle(text), head: [], tail: [] } };
  },

  serialize(entries, layout) {
    refuseRepeatedNames(entries);
    return writeJson(
      entries.map((entry) => [entry.name, textNode(entry.text)]),
      layout,
    );
  },
};
