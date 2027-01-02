import * as fc from "fast-check";
import { expect, test } from "vitest";
import { nearKeys } from "./near-keys";
import { LEAST_SIMILARITY, probesFor, similarityTo } from "./similarity";

const score = (a: string, b: string) => similarityTo(a)(b);

test("the less work a translation needs, the higher its similarity", () => {
  const source = "Pay {{amount}} now";
  const ranked = [
    "Pay {{amount}} now",
    "pay {{amount}}  now",
    "Pay {{amount}} now!",
    "Pay {total} now",
    "Pay {{amount}} right now",
    "Your cart is empty",
  ].map((other) => score(source, other));
  expect(ranked.slice(0, 4)).toEqual([1, 0.99, 0.98, 0.97]);
  expect(ranked[4]).toBeGreaterThan(LEAST_SIMILARITY);
  expect(ranked[4]).toBeLessThan(0.97);
  expect(ranked[5]).toBeLessThan(LEAST_SIMILARITY);
});

test("plural syntax does not make two different messages similar", () => {
  const orders = "{count, plural, one {# order} other {# orders}}";
  const invoices = "{count, plural, one {# invoice} other {# invoices}}";
  expect(score(orders, invoices)).toBeLessThan(LEAST_SIMILARITY);
  expect(score(orders, "{n, plural, one {# order} other {# orders}}")).toBe(0.97);
});

test("texts without words are similar to nothing but themselves", () => {
  expect(score("{{a}}", "{{b}}")).toBe(0);
  expect(probesFor("{{a}} – {{b}}")).toBeNull();
});

test("languages written without spaces are compared by pairs of characters", () => {
  expect(score("注文を確認する", "注文を確認しました")).toBeGreaterThan(LEAST_SIMILARITY);
  expect(probesFor("注文")?.pieces).toEqual(["注文"]);
});

const words = fc.stringMatching(/^[a-z]{2,8}( [a-z]{2,8}){0,8}$/);

test("similarity is symmetric, bounded and 1 only for the same text", async () => {
  await fc.assert(
    fc.property(words, words, (a, b) => {
      expect(score(a, b)).toBeCloseTo(score(b, a), 10);
      expect(score(a, b)).toBeGreaterThanOrEqual(0);
      expect(score(a, b) === 1).toBe(a === b);
    }),
  );
});

test("the probes find every text that is clearly similar", async () => {
  await fc.assert(
    fc.property(words, words, (a, b) => {
      const other = `${a} ${b.split(" ")[0]}`;
      if (score(a, other) < 0.75) return;
      const probes = probesFor(a);
      const hits = probes?.pieces.filter((piece) => other.includes(piece)).length ?? 0;
      expect(hits).toBeGreaterThanOrEqual(probes?.leastShared ?? 1);
      expect(other.length).toBeGreaterThanOrEqual(probes?.shortest ?? 0);
      expect(other.length).toBeLessThanOrEqual(probes?.longest ?? 0);
    }),
  );
});

test("neighbours are the keys that share the longest beginning of the name", () => {
  const names = [
    "cart.empty",
    "checkout.payButton",
    "checkout.payHint",
    "checkout.title",
    ...Array.from({ length: 20 }, (_unused, index) => `menu.item${index}`),
  ]
    .sort()
    .map((name) => ({ name }));
  expect(nearKeys("checkout.payTitle", names, 8).map((key) => key.name)).toEqual([
    "checkout.payHint",
    "checkout.payButton",
    "checkout.title",
  ]);
  expect(nearKeys("footer", names, 8)).toEqual([]);
  expect(nearKeys("b", [{ name: "a" }, { name: "b" }, { name: "c" }], 8)).toHaveLength(2);
});
