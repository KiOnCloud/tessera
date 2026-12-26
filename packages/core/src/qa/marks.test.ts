import { expect, test } from "vitest";
import type { GlossaryTerm } from "./glossary";
import { findMarks } from "./marks";

const term = (text: string): GlossaryTerm => ({
  term: text,
  kind: "keep",
  caseSensitive: false,
  translations: {},
});
const marked = (source: string, glossary: GlossaryTerm[]) =>
  findMarks(source, glossary, "json").map((mark) => [
    mark.kind,
    source.slice(mark.start, mark.end),
  ]);

test("placeholders and glossary terms are marked in text order", () => {
  expect(
    marked("Your order is ready for pickup at {store}.", [term("pickup"), term("order")]),
  ).toEqual([
    ["term", "order"],
    ["term", "pickup"],
    ["placeholder", "{store}"],
  ]);
});

test("a term mark carries the glossary term it matched", () => {
  expect(findMarks("Join Kopi Club", [term("kopi club")], "icu")).toEqual([
    { kind: "term", start: 5, end: 14, term: "kopi club" },
  ]);
});

test("when two terms overlap, the longer one is marked", () => {
  expect(marked("Join Kopi Club today", [term("Kopi"), term("Kopi Club")])).toEqual([
    ["term", "Kopi Club"],
  ]);
  expect(marked("Kopi Club card", [term("Club card"), term("Kopi Club")])).toEqual([
    ["term", "Kopi Club"],
  ]);
});

test("a term inside a placeholder is not marked", () => {
  expect(marked("Hello {{name}}, your name is saved", [term("name")])).toEqual([
    ["placeholder", "{{name}}"],
    ["term", "name"],
  ]);
});

test("marks never overlap", () => {
  const marks = findMarks(
    "{count, plural, one {# order at {store}} other {# orders at {store}}}",
    [term("order"), term("store"), term("count")],
    "icu",
  );
  for (const [index, mark] of marks.entries()) {
    const next = marks[index + 1];
    if (next) expect(mark.end).toBeLessThanOrEqual(next.start);
  }
  expect(marks.filter((mark) => mark.kind === "placeholder")).toHaveLength(3);
});
