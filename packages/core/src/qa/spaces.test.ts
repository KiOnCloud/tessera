import { describe, expect, test } from "vitest";
import { type FaultySample, reportedBy, reportedFor, type Sample } from "./finding-samples";

describe("spaces", () => {
  test.for<FaultySample>([
    ["Save it now", "Lưu  nó   ngay", "vi", "doubled space", "Lưu nó ngay"],
    ["Save now", "احفظ  الآن", "ar", "doubled space", "احفظ الآن"],
    ["Name: x", "Nom\u00A0 : x", "fr", "doubled space", "Nom\u00A0: x"],
    ["Save files", "Speichere\u00A0Dateien", "de", "extra non-breaking space", "Speichere Dateien"],
    [
      "Up to 10\u00A0GB",
      "Tối đa 10 GB",
      "vi",
      "missing non-breaking space after 10",
      "Tối đa 10\u00A0GB",
    ],
  ])("wrong spaces: %s | %s (%s)", ([source, target, lang, detail, fix]) => {
    expect(reportedBy("spacing", [source, target, lang])).toEqual([
      { check: "spacing", detail, fix },
    ]);
  });

  test.each<Sample>([
    ["Delete it: now", "Supprimer\u00A0: maintenant", "fr"],
    ["Really?", "Vraiment\u202F?", "fr"],
    ["10 km", "10\u00A0km", "de"],
    ["Save all files", "すべてのファイルを保存", "ja"],
    ["a  b", "c  d", "de"],
    ["One\n  Two", "Một\n  Hai", "vi"],
  ])("right spaces: %s | %s (%s)", (...sample) => {
    expect(reportedBy("spacing", sample)).toEqual([]);
  });

  test("a doubled space in one branch is fixed there and nowhere else", () => {
    const source = "Delete {count, plural, one {# file} other {# files}}";
    const target = "Lösche {count, plural, one {# Datei} other {#  Dateien}}";
    expect(reportedFor([source, target, "de"], "icu")).toEqual([
      {
        check: "spacing",
        detail: "doubled space",
        fix: "Lösche {count, plural, one {# Datei} other {# Dateien}}",
      },
    ]);
  });

  test("spaces that meet at the edge of a branch are never cut out of the syntax", () => {
    const source = "{count, plural, one {# file} other {# files}} left";
    const target = "{count, plural, one {# Datei } other {# Dateien }} übrig";
    expect(reportedBy("spacing", [source, target, "de"], "icu")).toEqual([
      { check: "spacing", detail: "doubled space", fix: undefined },
    ]);
  });
});

describe("line breaks", () => {
  test.for<FaultySample>([
    ["One.\nTwo.", "Một. Hai.", "vi", "0 instead of 1"],
    ["One. Two.", "Một.\nHai.", "vi", "1 instead of 0"],
    ["One.\\nTwo.", "Một. Hai.", "vi", "0 instead of 1"],
  ])("lines differ: %j | %j (%s)", ([source, target, lang, detail]) => {
    expect(reportedBy("line-breaks", [source, target, lang])).toMatchObject([{ detail }]);
  });

  test.each<Sample>([
    ["One.\nTwo.", "Một.\nHai.", "vi"],
    ["One.\r\nTwo.", "一。\n二。", "ja"],
    ["a long text\nthat is wrapped", "ein langer umbrochener Text", "de"],
    ["One.", "Một.\n", "vi"],
  ])("lines agree: %j | %j (%s)", (...sample) => {
    expect(reportedBy("line-breaks", sample)).toEqual([]);
  });
});
