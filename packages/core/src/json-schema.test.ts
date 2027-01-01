import { expect, test } from "vitest";
import {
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
