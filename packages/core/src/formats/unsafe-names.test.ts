import { expect, test } from "vitest";
import { MOST_SPECIFIC_FIRST } from "./file-adapters";

const NAMES = ["__proto__", "constructor", "toString", "hasOwnProperty", "prototype"];
const options = { lang: "en" };

const cases = MOST_SPECIFIC_FIRST.map((adapter) => [adapter.id, adapter] as const);

test.each(cases)("%s treats names of object members as keys like others", (_id, adapter) => {
  const entries = NAMES.map((name) => ({
    name,
    text: adapter.id === "ios-stringsdict" ? "{count, plural, one {# a} other {# b}}" : `a ${name}`,
  }));
  const { data, losses } = adapter.create(entries, options);
  expect(losses).toEqual([]);
  const read = adapter.read(data, options).entries;
  expect(read.map((entry) => entry.name).sort()).toEqual([...NAMES].sort());
  expect(adapter.merge(data, read, options).data).toBe(data);
  expect(Object.keys(Object.prototype)).toEqual([]);
  expect("polluted" in {}).toBe(false);
});

test.each(["json-nested", "i18next", "yaml", "yaml-rails"] as const)(
  "%s keeps a group named __proto__ apart from the prototype",
  (id) => {
    const adapter = MOST_SPECIFIC_FIRST.find((candidate) => candidate.id === id);
    const entries = [{ name: "__proto__.polluted", text: "yes" }];
    const written = adapter?.create(entries, options);
    expect(written?.losses).toEqual([]);
    expect(adapter?.read(written?.data ?? "", options).entries).toEqual(entries);
    expect("polluted" in {}).toBe(false);
  },
);
