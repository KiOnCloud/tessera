import { parse, TYPE } from "@formatjs/icu-messageformat-parser";
import * as fc from "fast-check";
import { expect, test } from "vitest";
import { isChoice, type Message, parseMessage } from "./message.ts";
import { asText, showMessage } from "./show-message.ts";

const shown = (text: string, values: Record<string, unknown> = {}, language = "en") => {
  const message = parseMessage(text);
  return message === null
    ? null
    : asText(showMessage(message, values, { language, timeZone: "UTC" }));
};

test("a value takes the place of its name, and a name without a value stays readable", () => {
  expect(shown("Hi {name}!", { name: "An" })).toBe("Hi An!");
  expect(shown("Hi { name }!", { name: "" })).toBe("Hi !");
  expect(shown("Hi {name}!")).toBe("Hi {name}!");
});

test("a plural takes the exact case, then the form of the language, after its offset", () => {
  const files = "{n, plural, =0 {None} one {# file} other {# files}}";
  expect([0, 1, 2, 1234].map((n) => shown(files, { n }))).toEqual([
    "None",
    "1 file",
    "2 files",
    "1,234 files",
  ]);
  const party =
    "{n, plural, offset:1 =1 {{who}} one {{who} and # other} other {{who} and # others}}";
  expect([1, 2, 3].map((n) => shown(party, { n, who: "An" }))).toEqual([
    "An",
    "An and 1 other",
    "An and 2 others",
  ]);
  expect(
    shown(
      "{n, plural, one {# plik} few {# pliki} many {# plików} other {# pliku}}",
      { n: 5 },
      "pl",
    ),
  ).toBe("5 plików");
  expect(shown(files)).toBe("{n} files");
});

test("an ordinal and a select choose a case, and # inside a select is the number around it", () => {
  const place = "{n, selectordinal, one {#st} two {#nd} few {#rd} other {#th}}";
  expect([1, 2, 3, 4, 11].map((n) => shown(place, { n }))).toEqual([
    "1st",
    "2nd",
    "3rd",
    "4th",
    "11th",
  ]);
  const nested = "{n, plural, other {{who, select, she {her #} other {their #}}}}";
  expect(shown(nested, { n: 2, who: "she" })).toBe("her 2");
  expect(shown(nested, { n: 2, who: "toString" })).toBe("their 2");
});

test("an apostrophe is one, unless it stands before a brace", () => {
  expect(shown("It's {name}'s", { name: "An" })).toBe("It's An's");
  expect(shown("Use '{' to start")).toBe("Use { to start");
  expect(shown("} ends {name}", { name: "it" })).toBe("} ends it");
  expect(shown("l''{name}", { name: "An" })).toBe("l'An");
  expect(shown("l'<a>article</a>")).toBe("l'<a>article</a>");
  expect(shown("{n, plural, other {'#' #}}", { n: 2 })).toBe("# 2");
});

test.each([
  ["{n, number}", 1234.5, "1,234.5"],
  ["{n, number, integer}", 1234.5, "1,235"],
  ["{n, number, percent}", 0.25, "25%"],
  ["{n, number, ::currency/EUR}", 12, "€12.00"],
  ["{n, number, ::currency/EUR .00 unit-width-iso-code}", 12, "EUR\u00a012.00"],
  ["{n, number, ::K}", 12_000, "12K"],
  ["{n, number, ::.0#}", 1.5, "1.5"],
  ["{n, number, ::@@@}", 1234.5, "1,230"],
  ["{n, number, ::000}", 7, "007"],
  ["{n, number, ::+!}", 7, "+7"],
  ["{n, number, ::scale/0.01 .00}", 1234, "12.34"],
  ["{n, number, ::unit/kilometer}", 3, "3 km"],
  ["{n, number, #,##0.00}", 1234.5, "1,234.5"],
  ["{n, number, ::currency/WRONG}", 12, "12"],
  ["{n, number}", "a few", "a few"],
])("%s of %s shows %s", (text, n, expected) => {
  expect(shown(text, { n })).toBe(expected);
});

test.each([
  ["{d, date}", "Jan 2, 2027"],
  ["{d, date, short}", "1/2/27"],
  ["{d, date, long}", "January 2, 2027"],
  ["{d, date, full}", "Saturday, January 2, 2027"],
  ["{d, date, ::yMMMd}", "Jan 2, 2027"],
  ["{d, date, ::yQ}", "Jan 2, 2027"],
  ["{d, time, short}", "3:04 PM"],
  ["{d, time, ::Hmm}", "15:04"],
])("%s shows %s", (text, expected) => {
  const words = shown(text, { d: new Date("2027-01-02T15:04:05Z") });
  expect(words?.replaceAll("\u202f", " ")).toBe(expected);
});

test.each(["{", "{name", "{}", "{n, plural, one {#}}", "{n, plural, other #}", "{n, select}"])(
  "%s is no message",
  (text) => {
    expect(parseMessage(text)).toBeNull();
  },
);

test("thousands of plurals in each other are no message and no crash", () => {
  const deep = `${"{n, plural, other {".repeat(20_000)}a${"}}".repeat(20_000)}`;
  expect(parseMessage(deep)).toBeNull();
});

type Plain = (string | [string, string] | [string, string, number, [string, Plain][]])[];

const byLabel = (cases: [string, Plain][]) => cases.toSorted(([a], [b]) => (a < b ? -1 : 1));

const ours = (message: Message): Plain =>
  message.map((part) => {
    if (typeof part === "string") return part;
    if (part.is === "count") return ["count", ""];
    if (!isChoice(part)) return [part.is, part.name];
    const cases = [...part.cases].map(([label, inner]): [string, Plain] => [label, ours(inner)]);
    return [part.is, part.name, part.offset, byLabel(cases)];
  });

const SHAPES: Partial<Record<TYPE, string>> = {
  [TYPE.argument]: "value",
  [TYPE.number]: "number",
  [TYPE.date]: "date",
  [TYPE.time]: "time",
};

const theirs = (elements: ReturnType<typeof parse>): Plain => {
  const parts: Plain = [];
  for (const element of elements) {
    const before = parts.at(-1);
    if (element.type === TYPE.literal) {
      if (typeof before === "string") parts[parts.length - 1] = before + element.value;
      else parts.push(element.value);
    } else if (element.type === TYPE.pound) parts.push(["count", ""]);
    else if (element.type === TYPE.select || element.type === TYPE.plural) {
      const isPlural = element.type === TYPE.plural;
      const is = !isPlural
        ? "select"
        : element.pluralType === "ordinal"
          ? "selectordinal"
          : "plural";
      const cases = Object.entries(element.options).map(([label, { value }]): [string, Plain] => [
        label,
        theirs(value),
      ]);
      parts.push([is, element.value, isPlural ? (element.offset ?? 0) : 0, byLabel(cases)]);
    } else if (element.type !== TYPE.tag) parts.push([SHAPES[element.type] ?? "", element.value]);
  }
  return parts;
};

const piece = fc.constantFrom(
  ..."{}{}{}'''#, \n=01".split(""),
  "a",
  "name",
  "{name}",
  "{n, number}",
  "{d, date, short}",
  "{n, plural, one {",
  "{n, plural, offset:1 =1 {",
  "{n, selectordinal, other {",
  "{who, select, she {",
  "} other {",
  "}}",
  "''",
  "'{",
);

test("every message of the reference parser reads the same here", async () => {
  await fc.assert(
    fc.property(fc.array(piece, { maxLength: 14 }), (pieces) => {
      const text = pieces.join("");
      let reference: Plain;
      try {
        reference = theirs(parse(text, { ignoreTag: true }));
      } catch {
        return;
      }
      const message = parseMessage(text);
      expect(message === null ? null : ours(message)).toEqual(reference);
    }),
    { numRuns: 20_000 },
  );
});
