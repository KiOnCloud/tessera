import { expect, test } from "vitest";
import { blockingErrors, type GlossaryTerm, runChecks, syntaxForFormat } from "./index";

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
  const checks = runChecks({ source, target: source, lang: "vi", glossary: [], syntax: "json" });
  expect(checks.map((check) => check.id)).toEqual(["placeholders", "edge-spaces"]);
  expect(
    runChecks({
      source,
      target: source,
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
