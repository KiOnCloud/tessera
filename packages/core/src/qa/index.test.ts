import { describe, expect, test } from "vitest";
import {
  blockingErrors,
  CHECK_DESCRIPTIONS,
  CHECK_IDS,
  type Check,
  type ChecksInput,
  CONFIGURABLE_CHECKS,
  DEFAULT_LEVELS,
  fixText,
  type GlossaryTerm,
  keepCheckSettings,
  levelsFor,
  runChecks,
  syntaxForFormat,
} from "./index";

const glossary: GlossaryTerm[] = [
  {
    term: "pickup",
    kind: "translate",
    caseSensitive: false,
    translations: { vi: "nhận tại quầy" },
  },
];
const source = "Your order is ready for pickup at {store}.";

test("a good translation passes every check", () => {
  const checks = runChecks({
    source,
    target: "Đơn của bạn đã sẵn sàng để nhận tại quầy ở {store}.",
    lang: "vi",
    maxLength: 80,
    glossary,
    syntax: "json",
  });
  expect(checks.map((check) => [check.id, check.level, check.ok])).toEqual([
    ["placeholders", "error", true],
    ["length", "warn", true],
    ["edge-spaces", "warn", true],
    ["glossary:pickup", "warn", true],
  ]);
  expect(blockingErrors(checks)).toEqual([]);
});

test("a missing placeholder is the only thing that blocks approval", () => {
  const checks = runChecks({
    source,
    target: "Đơn của bạn đã sẵn sàng để lấy. ",
    lang: "vi",
    maxLength: 10,
    glossary,
    syntax: "json",
  });
  expect(checks.filter((check) => !check.ok).map((check) => [check.id, check.level])).toEqual([
    ["placeholders", "error"],
    ["length", "warn"],
    ["edge-spaces", "warn"],
    ["glossary:pickup", "warn"],
  ]);
  expect(blockingErrors(checks)).toEqual(["Missing {store}."]);
});

test("without a length limit there is no length check", () => {
  const target = "Đơn của bạn đã sẵn sàng để nhận tại {store}.";
  const checks = runChecks({ source, target, lang: "vi", glossary: [], syntax: "json" });
  expect(checks.map((check) => check.id)).toEqual(["placeholders", "edge-spaces"]);
  expect(
    runChecks({
      source,
      target,
      lang: "vi",
      maxLength: null,
      glossary: [],
      syntax: "json",
    }),
  ).toHaveLength(2);
});

test("with no placeholder syntax, braces are plain text", () => {
  const checks = runChecks({
    source: 'Send {"amount": 5}',
    target: "Gửi dữ liệu mẫu",
    lang: "vi",
    glossary: [],
    syntax: "none",
  });
  expect(blockingErrors(checks)).toEqual([]);
});

test("ARB projects use ICU placeholders; JSON projects use the mixed set", () => {
  expect(syntaxForFormat("arb")).toBe("icu");
  expect(syntaxForFormat("json-flat")).toBe("json");
  expect(syntaxForFormat("json-nested")).toBe("json");
});

const levelsOfFailing = (checks: readonly Check[]) =>
  Object.fromEntries(checks.filter(({ ok }) => !ok).map(({ check, level }) => [check, level]));
const findingsOf = (checks: readonly Check[]) =>
  checks.flatMap(({ check, ok, detail }) =>
    ok || detail === undefined ? [] : [{ check, detail }],
  );

const flawed: ChecksInput = {
  source: "Save {count} files for 5 people.",
  target: "Lưu tệp cho mọi người ",
  lang: "vi",
  maxLength: 10,
  glossary: [],
  syntax: "json",
};

describe("levels", () => {
  test("only broken tags and impossible plural forms join the checks that block approval", () => {
    const blocking = CHECK_IDS.filter((check) => DEFAULT_LEVELS[check] === "error");
    expect(blocking).toEqual(["placeholders", "icu", "broken-tags", "plural-forms"]);
    expect(levelsOfFailing(runChecks(flawed))).toEqual({
      placeholders: "error",
      length: "warn",
      "edge-spaces": "warn",
      numbers: "warn",
      punctuation: "warn",
    });
  });

  test("a level can be raised, and a check switched off", () => {
    const levels = { numbers: "error", punctuation: "off", length: "off" } as const;
    const checks = runChecks({ ...flawed, levels });
    expect(levelsOfFailing(checks)).toEqual({
      placeholders: "error",
      "edge-spaces": "warn",
      numbers: "error",
    });
    expect(blockingErrors(checks)).toContain("The number 5 is missing.");
  });

  test("an error can be lowered", () => {
    const input = { ...flawed, source: "<b>Save</b> it", target: "<b>Lưu lại", maxLength: null };
    expect(levelsOfFailing(runChecks(input))).toEqual({ "broken-tags": "error" });
    const checks = runChecks({ ...input, levels: { "broken-tags": "warn" } });
    expect(levelsOfFailing(checks)).toEqual({ "broken-tags": "warn" });
    expect(blockingErrors(checks)).toEqual([]);
  });

  test("a check that is off is not listed when it passes either", () => {
    const input = { ...flawed, target: "Lưu {count} tệp cho 5 người.", maxLength: 99 };
    const idsWith = (levels: ChecksInput["levels"]) =>
      runChecks({ ...input, levels }).map(({ id }) => id);
    expect(idsWith({})).toEqual(["placeholders", "length", "edge-spaces"]);
    expect(idsWith({ length: "off" })).toEqual(["placeholders", "edge-spaces"]);
  });

  test("placeholders and plural syntax can never be lowered or ignored", () => {
    const broken: ChecksInput = {
      source: "{count, plural, one {# cup} other {# cups}} {name}",
      target: "{count, plural, one {# ly}}",
      lang: "vi",
      glossary: [],
      syntax: "icu",
    };
    const checks = runChecks({
      ...broken,
      levels: { placeholders: "off", icu: "warn" },
      ignored: findingsOf(runChecks(broken)),
    });
    expect(levelsOfFailing(checks)).toMatchObject({ placeholders: "error", icu: "error" });
    expect(blockingErrors(checks)).toEqual(blockingErrors(runChecks(broken)));
  });
});

describe("ignored findings", () => {
  const numbers: ChecksInput = {
    source: "From 5 to 12 files",
    target: "Từ vài đến nhiều tệp",
    lang: "vi",
    glossary: [],
    syntax: "json",
  };
  const detailsWith = (ignored: ChecksInput["ignored"]) =>
    findingsOf(runChecks({ ...numbers, ignored })).map(({ detail }) => detail);

  test("a finding is gone when its check and detail are ignored, and others stay", () => {
    expect(detailsWith([])).toEqual(["missing 5", "missing 12"]);
    expect(detailsWith([{ check: "numbers", detail: "missing 5" }])).toEqual(["missing 12"]);
  });

  test("a detail ignored for one check does not silence another", () => {
    expect(detailsWith([{ check: "symbols", detail: "missing 5" }])).toHaveLength(2);
  });

  test("the warnings about length, edge spaces and the glossary can be ignored too", () => {
    const input: ChecksInput = { ...flawed, source, glossary };
    const ignored = findingsOf(runChecks(input));
    expect(ignored).toContainEqual({ check: "glossary", detail: "pickup" });
    expect(Object.keys(levelsOfFailing(runChecks({ ...input, ignored })))).toEqual([
      "placeholders",
    ]);
  });
});

test("every failing check has a detail and an id of its own", () => {
  const failing = runChecks({
    ...flawed,
    source: "Save 5 of 7 <b>files</b> at https://a.example for $9.",
  }).filter(({ ok }) => !ok);
  expect(failing.length).toBeGreaterThan(6);
  expect(new Set(failing.map(({ id }) => id)).size).toBe(failing.length);
  for (const { detail } of failing) expect(detail).toBeTruthy();
});

test("edge spaces are fixed to those of the source", () => {
  const fixOf = (from: string, target: string, lang: string) =>
    runChecks({ source: from, target, lang, glossary: [], syntax: "json" }).find(
      ({ id }) => id === "edge-spaces",
    )?.fix;
  expect(fixOf("Save", " Lưu ", "vi")).toBe("Lưu");
  expect(fixOf("Name: ", "Tên:", "vi")).toBe("Tên: ");
  expect(fixOf("Name: ", "名前：", "ja")).toBeUndefined();
  expect(fixOf("Save ", "  ", "vi")).toBeUndefined();
});

test("a fix that would break the length limit is not offered", () => {
  const input: ChecksInput = { ...flawed, source: "Saved.", target: "Đã lưu" };
  const fixWithin = (maxLength: number) =>
    runChecks({ ...input, maxLength }).find(({ check }) => check === "punctuation")?.fix;
  expect(fixWithin(7)).toBe("Đã lưu.");
  expect(fixWithin(6)).toBeUndefined();
});

test("an empty translation or source has no finding of a new check", () => {
  for (const [from, target] of [
    ["Save 5 files.", ""],
    ["Save 5 files.", "  "],
    ["", "Lưu 5 tệp."],
  ] as const) {
    const checks = runChecks({ source: from, target, lang: "vi", glossary: [], syntax: "json" });
    expect(checks.map(({ id }) => id)).toEqual(["placeholders", "edge-spaces"]);
  }
});

test("every check is described, and all but placeholders and plural syntax can be configured", () => {
  for (const check of CHECK_IDS) {
    expect(CHECK_DESCRIPTIONS[check].label).not.toBe("");
    expect(CHECK_DESCRIPTIONS[check].description.endsWith(".")).toBe(true);
  }
  expect(CONFIGURABLE_CHECKS).toHaveLength(CHECK_IDS.length - 2);
  expect(CONFIGURABLE_CHECKS).not.toContain("placeholders");
  expect(CONFIGURABLE_CHECKS).not.toContain("icu");
});

describe("fixing and levels", () => {
  const input = (source: string, target: string) => ({
    source,
    target,
    lang: "vi",
    glossary: [],
    syntax: "json" as const,
  });

  test("every finding with one right answer is corrected, one after the other", () => {
    const fixed = fixText(input("Save your  changes! ", "Lưu  thay đổi"));
    expect(fixed).not.toBeNull();
    expect(runChecks(input("Save your  changes! ", fixed ?? "")).filter((c) => c.fix)).toEqual([]);
    expect(fixText(input("Save", "Lưu"))).toBeNull();
  });

  test("a fix can be limited to one check, and the first letter needs a person to ask for it", () => {
    const at = input("Save changes ", "lưu thay đổi");
    expect(fixText(at, ["edge-spaces"])).toBe("lưu thay đổi ");
    expect(fixText(at)).toBe("lưu thay đổi ");
    expect(fixText(at, ["capitalization"])).toBe("Lưu thay đổi");
  });

  test("a language overrides the project, and unknown or locked settings are dropped", () => {
    expect(levelsFor({ numbers: "error", tags: "off" }, { numbers: "off" })).toEqual({
      numbers: "off",
      tags: "off",
    });
    expect(
      keepCheckSettings({ numbers: "error", icu: "off", tags: "loud", nothing: "off" }),
    ).toEqual({ numbers: "error" });
    expect(keepCheckSettings(null)).toEqual({});
  });
});
