import { expect, test } from "vitest";
import { type FaultySample, reportedBy, type Sample } from "./finding-samples";

test.for<FaultySample>([
  ["Name (optional)", "Tên", "vi", "missing ( )"],
  ["Name", "Tên (không bắt buộc)", "vi", "extra ( )"],
  ["Name (optional)", "Tên (không bắt buộc", "vi", "lone (", "Tên (không bắt buộc)"],
  ["Name (optional)", "名前（任意", "ja", "lone （", "名前（任意）"],
  ["The last (open) file", "Die letzte offene) Datei", "de", "lone )"],
  ["Press [Save]", "Nhấn Lưu", "vi", "missing [ ]"],
  ["Hi {name}", "Chào {name}}", "vi", "lone }"],
])("brackets differ: %s | %s (%s)", ([source, target, lang, detail, fix]) => {
  expect(reportedBy("brackets", [source, target, lang])).toEqual([
    { check: "brackets", detail, fix },
  ]);
});

test.each<Sample>([
  ["Name (optional)", "名称（可选）", "zh"],
  ["Files", "Datei(en)", "de"],
  ["Delete {name}", "{name}을(를) 삭제", "ko"],
  ["1) First", "1) Erstens", "de"],
  ["Hi", "Chào :)", "vi"],
  ["Deploy", "Übernahme (deploy)", "de"],
  ["[Save]", "「保存」", "ja"],
  ["(see below", "(xem bên dưới", "vi"],
  ["Use '{' here", "Dùng '{' ở đây", "vi"],
])("brackets agree: %s | %s (%s)", (...sample) => {
  expect(reportedBy("brackets", sample)).toEqual([]);
});

test("braces are plain text when the project has no placeholders", () => {
  expect(reportedBy("brackets", ["A brace", "Dấu {", "vi"], "none")).toEqual([]);
});
