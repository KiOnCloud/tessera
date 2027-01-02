import { type MessageFormatElement, parse, TYPE } from "@formatjs/icu-messageformat-parser";
import * as fc from "fast-check";
import { expect, test } from "vitest";
import { MOST_SPECIFIC_FIRST } from "./file-adapters";
import { categoriesOf, categoryOf, escapeMessageText } from "./plurals";

const LANGUAGES = ["en", "vi", "pl", "ar"];
const NUMBERS = [...Array.from({ length: 31 }, (_, number) => number), 99, 100, 101, 102, 103, 111];
const NEVER_HELD = [
  "has a % right before its number, which would hide the number",
  "would read back as another text from this format",
];

function shown(elements: readonly MessageFormatElement[], lang: string, number: number): string {
  return elements
    .map((element) => {
      if (element.type === TYPE.literal) return element.value;
      if (element.type === TYPE.pound) return String(number);
      if (element.type !== TYPE.plural) return `<${"value" in element ? element.value : ""}>`;
      const option =
        element.options[`=${number}`] ??
        element.options[categoryOf(number, lang)] ??
        element.options.other;
      return shown(option?.value ?? [], lang, number);
    })
    .join("");
}

function shownForEveryNumber(text: string | undefined, lang: string): string[] {
  const elements = parse(text ?? "", { ignoreTag: true });
  return NUMBERS.map((number) => shown(elements, lang, number));
}

const piece = fc.oneof(
  fc.string({ unit: "grapheme", maxLength: 6 }),
  fc.string({ unit: fc.constantFrom(..."'\"{}#ds$1@&<>\\ =:._-é"), maxLength: 6 }),
);

const form = fc
  .tuple(piece, fc.constantFrom("#", "#", "", "{name}", "%d", "#%d"), piece)
  .map(([before, middle, after]) =>
    middle === ""
      ? escapeMessageText(before + after, true)
      : escapeMessageText(before, true) + middle + escapeMessageText(after, true),
  )
  .filter((text) => text !== "");

const plural = (lang: string) =>
  fc
    .record(Object.fromEntries(categoriesOf(lang).map((category) => [category, form])))
    .map((forms) => {
      const branches = Object.entries(forms).map(([category, text]) => `${category} {${text}}`);
      return `{count, plural, ${branches.join(" ")}}`;
    });

const adapters = MOST_SPECIFIC_FIRST.filter((adapter) => adapter.nativePlurals);
const cases = adapters.flatMap((adapter) =>
  LANGUAGES.map((lang) => [adapter.id, lang, adapter] as const),
);

test.each(cases)(
  "%s holds the plurals of %s and shows the same text for every number",
  async (_id, lang, adapter) => {
    const options = { lang };
    await fc.assert(
      fc.property(plural(lang), plural(lang), (first, second) => {
        const created = adapter.create([{ name: "files", text: first }], options);
        const merged = adapter.merge(created.data, [{ name: "files", text: second }], options);
        for (const [written, text] of [
          [created, first],
          [merged, second],
        ] as const) {
          for (const { effect, reason } of written.losses) {
            if (effect === "left-out") expect(NEVER_HELD).toContain(reason);
          }
          if (written.losses.length > 0) continue;
          const { entries } = adapter.read(written.data, options);
          expect(shownForEveryNumber(entries[0]?.text, lang)).toEqual(
            shownForEveryNumber(text, lang),
          );
          expect(adapter.merge(written.data, entries, options).data).toBe(written.data);
        }
      }),
    );
  },
);
