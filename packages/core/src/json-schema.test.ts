import { expect, test } from "vitest";
import {
  type AnySchema,
  countsOf,
  either,
  list,
  named,
  nullable,
  oneOf,
  problemsWith,
  record,
  text,
  whole,
  yesNo,
} from "./json-schema";

const pet = named(
  "Pet",
  record({ name: text(), kind: oneOf(["cat", "dog"]) }, { age: whole({ minimum: 0 }) }),
);
const shelf = record({
  pets: list(pet),
  owner: nullable(text()),
  counts: countsOf(["cats", "dogs"]),
});
const check = (value: unknown) => problemsWith(value, shelf.json, shelf.names);
const fine = { pets: [{ name: "Mun", kind: "cat", age: 3 }], owner: null, counts: { cats: 1 } };

test("a value that fits its schema has no problems", () => {
  expect(check(fine)).toEqual([]);
});

test("a problem names the place and what was expected there", () => {
  expect(check({ ...fine, pets: [{ name: 4, kind: "cow" }] })).toEqual([
    "$.pets[0].name: expected string, got number",
    '$.pets[0].kind: "cow" is not one of cat, dog',
  ]);
  expect(check({ ...fine, owner: 1 })).toEqual([
    expect.stringContaining("$.owner: fits none of 2"),
  ]);
  expect(check({ ...fine, counts: { birds: 1 } })).toEqual([
    "$.counts.birds: is not in the contract",
  ]);
  expect(check({ pets: [], counts: {} })).toEqual(["$.owner: is missing"]);
});

test("a whole number is not a fraction", () => {
  expect(check({ ...fine, pets: [{ name: "Mun", kind: "cat", age: 3.5 }] })).toHaveLength(1);
});

test("a named schema is written once and pointed at", () => {
  const both = either(pet, record({ gone: yesNo }));
  expect(both.json.anyOf?.[0]).toEqual({ $ref: "#/components/schemas/Pet" });
  expect(Object.keys(both.names)).toEqual(["Pet"]);
});

test("text, lists and numbers stay within their limits", () => {
  const found = (value: unknown, { json, names }: AnySchema) => problemsWith(value, json, names);
  const short = text({ minLength: 1, maxLength: 3 });
  const few = list(text(), { minItems: 1, maxItems: 2 });
  const small = whole({ minimum: 1, maximum: 50 });

  for (const [value, schema] of [
    ["abc", short],
    [["a", "b"], few],
    [50, small],
  ] as const) {
    expect(found(value, schema)).toEqual([]);
  }
  expect(found("", short)).toEqual(["$: is shorter than 1"]);
  expect(found("abcd", short)).toEqual(["$: is longer than 3"]);
  expect(found([], few)).toEqual(["$: has fewer entries than 1"]);
  expect(found(["a", "b", "c"], few)).toEqual(["$: has more entries than 2"]);
  expect(found(0, small)).toEqual(["$: is less than 1"]);
  expect(found(51, small)).toEqual(["$: is more than 50"]);
});
