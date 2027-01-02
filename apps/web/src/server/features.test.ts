import { expect, test } from "vitest";
import { RULES } from "./authz";
import { FEATURES, FeatureOff, readFeatures, requireFeature } from "./features";

test("every optional feature is off until the operator lists it", () => {
  expect(readFeatures(undefined)).toEqual([]);
  expect(readFeatures("")).toEqual([]);
  expect(readFeatures(" billing, ai-vendors ,billing")).toEqual(["ai-vendors", "billing"]);
});

test("an unknown feature stops the server instead of being ignored", () => {
  expect(() => readFeatures("billing,biling")).toThrow('got "biling"');
});

test("what belongs to a feature answers 404 until the feature is on", () => {
  for (const feature of FEATURES) {
    expect(() => requireFeature(feature, [])).toThrow(FeatureOff);
    expect(() => requireFeature(feature, [feature])).not.toThrow();
  }
  expect(() => requireFeature(undefined, [])).not.toThrow();
  expect(new FeatureOff().status).toBe(404);
});

test("an action that names a feature is refused while the feature is off", () => {
  for (const rule of Object.values(RULES)) {
    if (!("feature" in rule)) continue;
    expect(() => requireFeature(rule.feature as (typeof FEATURES)[number], [])).toThrow(FeatureOff);
  }
});
