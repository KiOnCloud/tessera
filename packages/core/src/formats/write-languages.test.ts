import { describe, expect, test } from "vitest";
import { fileAdapterFor } from "./file-adapters";
import { type Entry, FORMAT_IDS, type FormatId } from "./types";
import { writeLanguages } from "./write-languages";

const source: Entry[] = [
  { name: "cart.empty", text: "Your cart is empty", context: "Shown on the cart page" },
  { name: "home.title", text: "Welcome, {name}" },
];
const vi: Entry[] = [{ name: "home.title", text: "Chào, {name}" }];
const ja: Entry[] = [
  { name: "cart.empty", text: "カートは空です" },
  { name: "home.title", text: "ようこそ、{name}" },
];

const textsIn = (format: FormatId, data: string | Uint8Array, lang: string) =>
  Object.fromEntries(
    fileAdapterFor(format)
      .read(data, { lang, sourceLang: "en" })
      .entries.map(({ name, text }) => [name, text]),
  );

describe.each(["csv", "xlsx", "xcstrings"] as const)("one %s file for every language", (format) => {
  const first = writeLanguages(format, null, {
    sourceLang: "en",
    source,
    languages: [
      { lang: "vi", entries: vi },
      { lang: "ja", entries: ja },
    ],
  });

  test("holds the source and each translation", () => {
    expect(first.losses).toEqual([]);
    expect(textsIn(format, first.data, "en")).toEqual({
      "cart.empty": "Your cart is empty",
      "home.title": "Welcome, {name}",
    });
    expect(textsIn(format, first.data, "vi")).toEqual({ "home.title": "Chào, {name}" });
    expect(textsIn(format, first.data, "ja")).toMatchObject({ "cart.empty": "カートは空です" });
  });

  test("takes out a text of one language only, and adds the source of a new key", () => {
    const { data } = writeLanguages(format, first.data, {
      sourceLang: "en",
      source: [...source, { name: "pay", text: "Pay" }],
      languages: [{ lang: "ja", entries: [{ name: "pay", text: "支払う" }] }],
    });
    expect(textsIn(format, data, "ja")).toEqual({ pay: "支払う" });
    expect(textsIn(format, data, "vi")).toEqual({ "home.title": "Chào, {name}" });
    expect(textsIn(format, data, "en")).toMatchObject({
      pay: "Pay",
      "cart.empty": "Your cart is empty",
    });
  });

  test("is the same file when nothing changed", () => {
    const again = writeLanguages(format, first.data, {
      sourceLang: "en",
      source,
      languages: [{ lang: "vi", entries: vi }],
    });
    expect(again.data).toBe(first.data);
  });
});

test.each(FORMAT_IDS)("a new %s file for one language reads back the same texts", (format) => {
  const { data, losses } = writeLanguages(format, null, {
    sourceLang: "en",
    source,
    languages: [{ lang: "ja", entries: ja }],
  });
  const lost = new Set(losses.map((loss) => loss.name));
  const expected = ja.filter((entry) => !lost.has(entry.name));
  const read = textsIn(format, data, "ja");
  for (const { name, text } of expected) expect(read[name]).toBe(text);
});

test("a text of a language that no longer has it leaves the file", () => {
  const { data } = writeLanguages("properties", "# greeting\na=Một\nb=Hai\n", {
    sourceLang: "en",
    source: [],
    languages: [{ lang: "vi", entries: [{ name: "b", text: "Hai" }] }],
  });
  expect(data).not.toContain("Một");
  expect(data).toContain("b=Hai");
});
