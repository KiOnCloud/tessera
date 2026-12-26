import * as fc from "fast-check";
import { expect, test } from "vitest";
import { chunkRows, chunkValues, MAX_BOUND_PARAMETERS } from "./chunk";

const rows = (count: number) => Array.from({ length: count }, (_, index) => index);

test("a table with 8 columns takes 12 rows per statement", () => {
  const chunks = chunkRows(rows(30), 8);
  expect(chunks.map((chunk) => chunk.length)).toEqual([12, 12, 6]);
});

test("other column counts follow floor(100 / columns)", () => {
  expect(chunkRows(rows(250), 1).map((chunk) => chunk.length)).toEqual([100, 100, 50]);
  expect(chunkRows(rows(40), 3)[0]).toHaveLength(33);
  expect(chunkRows(rows(5), 51).map((chunk) => chunk.length)).toEqual([1, 1, 1, 1, 1]);
  expect(chunkRows(rows(2), 100)).toEqual([[0], [1]]);
});

test("no rows give no statements", () => {
  expect(chunkRows([], 8)).toEqual([]);
});

test("a row wider than one statement, or a nonsense width, is refused", () => {
  expect(() => chunkRows(rows(1), 101)).toThrow("does not fit in one statement");
  expect(() => chunkRows(rows(1), 0)).toThrow("positive whole number");
  expect(() => chunkRows(rows(1), 2.5)).toThrow("positive whole number");
});

test("chunks keep every row in order and never exceed the parameter limit", async () => {
  await fc.assert(
    fc.property(
      fc.array(fc.integer(), { maxLength: 400 }),
      fc.integer({ min: 1, max: MAX_BOUND_PARAMETERS }),
      (values, columns) => {
        const chunks = chunkRows(values, columns);
        expect(chunks.flat()).toEqual(values);
        for (const chunk of chunks) {
          expect(chunk.length).toBeGreaterThan(0);
          expect(chunk.length * columns).toBeLessThanOrEqual(MAX_BOUND_PARAMETERS);
        }
      },
    ),
  );
});

test("a list of values leaves room for the other parameters of its statement", () => {
  expect(chunkValues(rows(250)).map((chunk) => chunk.length)).toEqual([100, 100, 50]);
  expect(chunkValues(rows(250), 1).map((chunk) => chunk.length)).toEqual([99, 99, 52]);
  expect(chunkValues([], 1)).toEqual([]);
  expect(() => chunkValues(rows(1), 100)).toThrow("leave no room for a value");
});
