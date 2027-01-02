import * as fc from "fast-check";
import { expect, test } from "vitest";
import { MOST_SPECIFIC_FIRST } from "./file-adapters";
import type { Entry, FileAdapter } from "./types";

const SPECIAL = "'\"{}#$%d1.[]: \n\\<>&a_-\t=@é🌱|~*!,;";

const anyText = fc.oneof(
  fc.string({ unit: "binary", maxLength: 12 }),
  fc.string({ unit: fc.constantFrom(...SPECIAL), maxLength: 12 }),
);
const identifier = fc
  .stringMatching(/^[a-z][a-z0-9_]{0,8}$/)
  .filter((name) => !/_(?:zero|one|two|few|many|other)$/.test(name));
const plainText = fc.stringMatching(/^[A-Za-zÀ-ỹ][A-Za-zÀ-ỹ0-9 ,.!?()']{0,20}[a-z.]$/);

const entriesOf = (name: fc.Arbitrary<string>, text: fc.Arbitrary<string>) =>
  fc.uniqueArray(fc.record({ name, text }), { selector: (entry) => entry.name, maxLength: 8 });

const anyEntries = entriesOf(fc.oneof(identifier, anyText), anyText);
const plainEntries = entriesOf(identifier, plainText);

const adapters = MOST_SPECIFIC_FIRST.filter((adapter) => adapter.id !== "ios-stringsdict");
const cases = adapters.map((adapter) => [adapter.id, adapter] as const);
const options = { lang: "en" };

const textsOf = (entries: readonly Entry[]) =>
  new Map(entries.map((entry) => [entry.name, entry.text]));

const readTexts = (adapter: FileAdapter, data: string | Uint8Array) =>
  textsOf(adapter.read(data, options).entries);

test.each(cases)(
  "%s reads back every entry that it did not report as lost",
  async (_id, adapter) => {
    await fc.assert(
      fc.property(anyEntries, (entries) => {
        const { data, losses } = adapter.create(entries, options);
        const lost = new Set(losses.map((loss) => loss.name));
        const kept = entries.filter((entry) => !lost.has(entry.name));
        expect(readTexts(adapter, data)).toEqual(textsOf(kept));
      }),
    );
  },
);

test.each(cases)("%s loses nothing of plain names and plain texts", async (_id, adapter) => {
  await fc.assert(
    fc.property(plainEntries, (entries) => {
      const { data, losses } = adapter.create(entries, options);
      expect(losses).toEqual([]);
      expect(readTexts(adapter, data)).toEqual(textsOf(entries));
    }),
  );
});

test.each(cases)("%s returns the same file when no value differs", async (_id, adapter) => {
  await fc.assert(
    fc.property(anyEntries, (entries) => {
      const { data } = adapter.create(entries, options);
      const { entries: found } = adapter.read(data, options);
      expect(adapter.merge(data, found, options).data).toBe(data);
    }),
  );
});

test.each(cases)(
  "%s changes, adds and removes only what a merge asks for",
  async (_id, adapter) => {
    await fc.assert(
      fc.property(anyEntries, anyEntries, fc.nat(3), (before, changes, removals) => {
        const { data } = adapter.create(before, options);
        const old = readTexts(adapter, data);
        const remove = [...old.keys()].slice(0, removals);
        const merged = adapter.merge(data, changes, { ...options, remove });
        const unmet = new Set(merged.losses.map((loss) => loss.name));
        const wanted = new Map(old);
        for (const name of remove) if (!unmet.has(name)) wanted.delete(name);
        for (const { name, text } of changes) if (!unmet.has(name)) wanted.set(name, text);
        expect(readTexts(adapter, merged.data)).toEqual(wanted);
      }),
    );
  },
);
