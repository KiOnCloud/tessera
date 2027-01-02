import { describe, expect, test } from "vitest";
import { reportedBy, reportedFor } from "./finding-samples";

const files = "{count, plural, one {# file} other {# files}}";

describe("placeholders in each branch", () => {
  test("a branch for several numbers has to print its number", () => {
    const target = "{count, plural, one {файл} few {# файла} many {# файлов} other {# файла}}";
    expect(reportedFor([files, target, "ru"], "icu")).toEqual([
      { check: "branch-placeholders", detail: "missing {count} in one", fix: undefined },
    ]);
  });

  test("a branch for one number may say it in words", () => {
    const target = "{count, plural, =0 {nichts} one {eine Datei} other {# Dateien}}";
    expect(reportedFor([files, target, "de"], "icu")).toEqual([]);
  });

  test("another placeholder is needed in every branch that the source has it in", () => {
    const source = "{count, plural, one {# file for {name}} other {# files for {name}}}";
    const target = "{count, plural, one {# Datei für {name}} other {# Dateien}}";
    expect(reportedBy("branch-placeholders", [source, target, "de"], "icu")).toMatchObject([
      { detail: "missing {name} in other" },
    ]);
  });

  test("the number that no branch prints is missed", () => {
    expect(reportedFor([files, "{count, plural, other {tệp}}", "vi"], "icu")).toMatchObject([
      { check: "branch-placeholders", detail: "missing {count} in other" },
    ]);
  });
});

test("an empty branch is reported unless it is for one number", () => {
  const empty = "{count, plural, one {# Datei} other {}}";
  expect(reportedBy("empty-branch", [files, empty, "de"], "icu")).toMatchObject([
    { detail: "other" },
  ]);
  const hidden = "{count, plural, =0 {} one {# Datei} other {# Dateien}}";
  expect(reportedFor([files, hidden, "de"], "icu")).toEqual([]);
});

test("unnumbered printf placeholders keep their order", () => {
  expect(reportedFor(["%d of %s", "%s trên %d", "vi"])).toEqual([
    { check: "placeholder-order", detail: "%s %d", fix: undefined },
  ]);
  expect(reportedFor(["%d of %s", "%d trên %s", "vi"])).toEqual([]);
  expect(reportedFor(["%1$d of %2$s", "%2$s trên %1$d", "vi"])).toEqual([]);
});
