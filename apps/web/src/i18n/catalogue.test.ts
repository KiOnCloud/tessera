import { FILE_FORMAT_IDS, FILE_FORMAT_NAMES } from "@tessera/core/formats/types";
import { NAMESPACE_MAX_LENGTH, NAMESPACE_RULE } from "@tessera/core/namespaces";
import { CHECK_DESCRIPTIONS, CHECK_IDS, type CheckId, runChecks } from "@tessera/core/qa/index";
import { expect, test } from "vitest";
import en from "./en.json";
import { textIn } from "./text";
import vi from "./vi.json";

const SHAPE_CHECKS: readonly CheckId[] = [
  "placeholders",
  "icu",
  "broken-tags",
  "tags",
  "plural-forms",
  "missing-plural-forms",
  "empty-branch",
  "branch-placeholders",
  "edge-spaces",
  "spacing",
  "line-breaks",
  "links",
  "brackets",
];

const vietnamese: Record<string, string> = vi;
const pairs = Object.entries(en).map(([key, source]) => ({
  key,
  source,
  target: vietnamese[key] ?? "",
}));

test("both languages have the same keys, in the same order", () => {
  expect(Object.keys(vi)).toEqual(Object.keys(en));
});

test("no text is empty", () => {
  expect(pairs.filter(({ source, target }) => source === "" || target === "")).toEqual([]);
});

test("every translation keeps the placeholders, plurals and tags of the English text", () => {
  const broken = pairs.flatMap(({ key, source, target }) =>
    runChecks({ source, target, lang: "vi", sourceLang: "en", glossary: [], syntax: "icu" })
      .filter((check) => !check.ok && SHAPE_CHECKS.includes(check.check))
      .map((check) => `${key}: ${check.message}`),
  );
  expect(broken).toEqual([]);
});

test("the English names of checks, formats and rules are the ones the core package gives", () => {
  const t = textIn("en");
  for (const id of CHECK_IDS) {
    expect(t(`check.${id}.label`)).toBe(CHECK_DESCRIPTIONS[id].label);
    expect(t(`check.${id}.description`)).toBe(CHECK_DESCRIPTIONS[id].description);
  }
  for (const id of FILE_FORMAT_IDS) expect(t(`fileFormat.${id}`)).toBe(FILE_FORMAT_NAMES[id]);
  expect(t("input.namespace", { max: NAMESPACE_MAX_LENGTH })).toBe(NAMESPACE_RULE);
});
