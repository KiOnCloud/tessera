import { describe, expect, test } from "vitest";
import { reportedBy, reportedFor, type Sample } from "./finding-samples";

const source = "{count, plural, one {# file} other {# files}}";
const details = (check: "plural-forms" | "missing-plural-forms", sample: Sample) =>
  reportedBy(check, sample).map(({ detail }) => detail);

describe("branches that the language never uses", () => {
  test("a category of another language is impossible", () => {
    const few = "{count, plural, one {# Datei} few {# Dateien} other {# Dateien}}";
    expect(details("plural-forms", [source, few, "de"])).toEqual(["few"]);
    const zero = "{count, plural, zero {Keine} one {# Datei} other {# Dateien}}";
    expect(details("plural-forms", [source, zero, "de"])).toEqual(["zero"]);
  });

  test("a misspelled name is fixed when only one form is missing", () => {
    const target = "{count, plural, eins {# Datei} other {# Dateien}}";
    const fixed = "{count, plural, one {# Datei} other {# Dateien}}";
    expect(reportedBy("plural-forms", [source, target, "de"])).toEqual([
      { check: "plural-forms", detail: "eins", fix: fixed },
    ]);
  });

  test("a branch that the source has too is left alone", () => {
    const copied = "{count, plural, one {# tệp} other {# tệp}}";
    expect(reportedFor([source, copied, "vi"])).toEqual([]);
  });

  test("zero, one and two stand for exact numbers in Flutter ARB", () => {
    const target = "{count, plural, zero {Keine} one {# Datei} other {# Dateien}}";
    expect(reportedBy("plural-forms", [source, target, "de"], "icu")).toEqual([]);
  });

  test("the rare French form for millions is possible and not needed", () => {
    const withMany = "{count, plural, one {# fichier} many {# de fichiers} other {# fichiers}}";
    const without = "{count, plural, one {# fichier} other {# fichiers}}";
    expect(reportedFor([source, withMany, "fr"])).toEqual([]);
    expect(reportedFor([source, without, "fr"])).toEqual([]);
  });
});

describe("branches that the language needs", () => {
  test.each<[...Sample, string[]]>([
    [source, "{count, plural, one {# plik} other {# pliku}}", "pl", ["few", "many"]],
    [source, "{count, plural, other {# Dateien}}", "de", ["one"]],
    [source, "{count, plural, one {ملف} other {# ملف}}", "ar", ["zero", "two", "few", "many"]],
  ])("%s | %s (%s)", (from, target, lang, missing) => {
    expect(details("missing-plural-forms", [from, target, lang])).toEqual(missing);
  });

  test("an exact number covers a form that is for this number alone", () => {
    const target = "{count, plural, =1 {eine Datei} other {# Dateien}}";
    expect(reportedFor([source, target, "de"])).toEqual([]);
  });

  test("languages with one form need only that", () => {
    for (const lang of ["vi", "ja", "zh", "th"]) {
      const target = "{count, plural, other {#}}";
      expect(details("missing-plural-forms", [source, target, lang])).toEqual([]);
    }
  });

  test("ordinals follow the rules for ordinals", () => {
    const ordinal = "{n, selectordinal, one {#st} two {#nd} few {#rd} other {#th}}";
    expect(reportedFor([ordinal, "{n, selectordinal, other {#.}}", "de"])).toEqual([]);
    const english = "{n, selectordinal, one {#st} other {#th}}";
    expect(details("missing-plural-forms", [ordinal, english, "en"])).toEqual(["two", "few"]);
  });

  test("a language without plural rules is not checked", () => {
    const target = "{count, plural, other {#}}";
    expect(details("missing-plural-forms", [source, target, "xx"])).toEqual([]);
    expect(details("missing-plural-forms", [source, target, "not a language"])).toEqual([]);
  });
});
