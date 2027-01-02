import { expect, test } from "vitest";
import { PACKS, PLANS } from "../../../test/billing-catalogue";
import { isStepUp, limitsOf, planSoldAs, readPlans } from "./plans";

const read = (plans: unknown = PLANS, packs: unknown = PACKS) =>
  readPlans(JSON.stringify(plans), JSON.stringify(packs));
const FREE = { id: "free", name: "Free", words: 10, credits: 2, seats: 2 };
const PRO = { ...FREE, id: "pro", name: "Pro", month: "pro-month" };

test("plans and packs are read in the order of the settings", () => {
  const plans = read();
  expect(plans.all.map(({ id }) => id)).toEqual(["free", "pro", "team"]);
  expect(plans.free).toEqual({ ...FREE, month: null, year: null });
  expect(plans.packs).toEqual(PACKS);
  expect(readPlans(JSON.stringify([FREE]), undefined).packs).toEqual([]);
});

test.each([
  ["no plans", [], "needs exactly one plan without a product"],
  ["two free plans", [FREE, { ...FREE, id: "other" }], "needs exactly one plan without a product"],
  ["no free plan", [PRO], "needs exactly one plan without a product"],
  ["a free plan that sells seats", [{ ...FREE, seats: "bought" }], "cannot sell seats"],
  ["a plan without a name", [FREE, { ...PRO, name: " " }], "needs an id and a name"],
  ["a limit that is missing", [FREE, { ...PRO, words: undefined }], '"words" of pro'],
  ["a limit below zero", [FREE, { ...PRO, credits: -1 }], '"credits" of pro'],
  ["a product that is a number", [FREE, { ...PRO, year: 7 }], '"year" of pro'],
  ["the same plan twice", [FREE, PRO, { ...PRO, month: "x" }], "plan pro is used twice"],
  ["the same product twice", [FREE, { ...PRO, year: "pro-month" }], "pro-month is used twice"],
  ["a list of texts", ["free"], "BILLING_PLANS must be a JSON list"],
])("%s is refused when the server starts", (_, plans, message) => {
  expect(() => read(plans)).toThrow(message);
});

test("settings that are not JSON and packs without credits are refused", () => {
  expect(() => readPlans("{", undefined)).toThrow("BILLING_PLANS must be a JSON list");
  expect(() => read(PLANS, [{ product: "pack", credits: 0 }])).toThrow("BILLING_CREDIT_PACKS");
  expect(() => read(PLANS, [{ product: "pro-month", credits: 5 }])).toThrow("used twice");
});

test("a larger plan and a longer period are steps up", () => {
  const plans = read();
  const sold = (product: string) => {
    const found = planSoldAs(plans, product);
    if (found === null) throw new Error(`${product} is not sold`);
    return found;
  };
  const climbs = (from: string, to: string) => isStepUp(plans, sold(from), sold(to));
  expect(climbs("pro-month", "pro-year")).toBe(true);
  expect(climbs("pro-year", "team-month")).toBe(true);
  expect(climbs("pro-year", "pro-month")).toBe(false);
  expect(climbs("team-month", "pro-year")).toBe(false);
  expect(planSoldAs(plans, "other")).toBeNull();
  expect(planSoldAs(plans, null)).toBeNull();
});

test("bought seats are the limit of a plan that sells them", () => {
  const team = read().all.at(-1);
  if (team === undefined) throw new Error("expected a plan");
  expect(limitsOf(team, 7)).toEqual({ wordLimit: null, creditLimit: 50, seatLimit: 7 });
  expect(limitsOf(team, null).seatLimit).toBe(1);
});
