import { describe, expect, test } from "vitest";
import { type FaultySample, reportedBy, type Sample } from "./finding-samples";
import { type ChecksInput, type GlossaryTerm, runChecks } from "./index";

const keep = (term: string): GlossaryTerm => ({
  term,
  kind: "keep",
  caseSensitive: false,
  translations: {},
});

const failing = (input: Omit<ChecksInput, "syntax" | "lang">) =>
  runChecks({ ...input, lang: "vi", syntax: "json" }).flatMap(({ ok, check }) =>
    ok ? [] : [check],
  );

describe("the first letter", () => {
  test.for<FaultySample>([
    ["Save", "lưu", "vi", "small letter in lưu", "Lưu"],
    ["Cancel", "iptal", "tr", "small letter in iptal", "İptal"],
    ["Ice", "ijs", "nl", "small letter in ijs", "IJs"],
    ["“Save” it", "„сохранить“", "ru", "small letter in сохранить", "„Сохранить“"],
    ["save", "Lưu", "vi", "capital in Lưu"],
  ])("differs: %s | %s (%s)", ([source, target, lang, detail, fix]) => {
    expect(reportedBy("capitalization", [source, target, lang])).toEqual([
      { check: "capitalization", detail, fix },
    ]);
  });

  test.each<Sample>([
    ["file", "Datei", "de"],
    ["Save", "保存", "ja"],
    ["Site", "webサイト", "ja"],
    ["Save", "حفظ", "ar"],
    ["Save", "บันทึก", "th"],
    ["Monday", "lundi", "fr"],
    ["Get iPhone", "iPhone holen", "de"],
    ["{name} left", "{name} đã rời", "vi"],
    ["Tomorrow evening", "'s Avonds", "nl"],
    ["Run <icon/> it", "<icon/> chạy", "vi"],
  ])("is right: %s | %s (%s)", (...sample) => {
    expect(reportedBy("capitalization", sample)).toEqual([]);
  });

  test("a name from the glossary keeps its small letter", () => {
    const input = { source: "Installed with it", target: "npm đã cài" };
    expect(failing({ ...input, glossary: [] })).toEqual(["capitalization"]);
    expect(failing({ ...input, glossary: [keep("npm")] })).toEqual([]);
  });

  test("the capital of a German noun in the source says nothing about the translation", () => {
    const input = { source: "Dateien", target: "tệp", glossary: [] };
    expect(failing(input)).toEqual(["capitalization"]);
    expect(failing({ ...input, sourceLang: "de" })).toEqual([]);
  });
});

describe("capital letters throughout", () => {
  test.for<FaultySample>([
    ["Delete the account", "XÓA TÀI KHOẢN", "vi", "only capitals"],
    ["Delete {name}", "УДАЛИТЬ {name}", "ru", "only capitals"],
    ["DELETE ACCOUNT", "Xóa tài khoản", "vi", "no capitals"],
  ])("differ: %s | %s (%s)", ([source, target, lang, detail]) => {
    expect(reportedBy("all-caps", [source, target, lang])).toMatchObject([{ detail }]);
  });

  test.each<Sample>([
    ["Delete account", "Xóa tài khoản", "vi"],
    ["DELETE ACCOUNT", "XÓA TÀI KHOẢN", "vi"],
    ["Delete account", "アカウントを削除", "ja"],
    ["DELETE ACCOUNT", "アカウントを削除", "ja"],
    ["Export as JSON", "JSON", "vi"],
    ["FAQ", "Câu hỏi thường gặp", "vi"],
    ["Yes", "CÓ", "vi"],
  ])("agree: %s | %s (%s)", (...sample) => {
    expect(reportedBy("all-caps", sample)).toEqual([]);
  });
});

describe("a word twice in a row", () => {
  test.for<FaultySample>([
    ["Save the file", "Die Datei Datei speichern", "de", "datei", "Die Datei speichern"],
    ["The files of the team", "Các tệp của của nhóm", "vi", "của", "Các tệp của nhóm"],
    ["The file", "Le le fichier", "fr", "le", "Le fichier"],
  ])("by mistake: %s | %s (%s)", ([source, target, lang, detail, fix]) => {
    expect(reportedBy("repeated-word", [source, target, lang])).toEqual([
      { check: "repeated-word", detail, fix },
    ]);
  });

  test.each<Sample>([
    ["You sign in", "Vous vous connectez", "fr"],
    ["Files that they need", "Dateien, die die Gruppe braucht", "de"],
    ["When you see her", "Wenn Sie sie sehen", "de"],
    ["One by one", "Tek tek", "tr"],
    ["Always on", "Luôn luôn bật", "vi"],
    ["Various", "いろいろ いろいろ", "ja"],
    ["Various", "ต่าง ต่าง", "th"],
    ["Knock knock", "Klopf klopf", "de"],
    ["Hi {name} {name}", "Chào {name} {name}", "vi"],
  ])("on purpose: %s | %s (%s)", (...sample) => {
    expect(reportedBy("repeated-word", sample)).toEqual([]);
  });
});

describe("the same text as the source", () => {
  test.each<Sample>([
    ["Save changes", "Save changes", "vi"],
    ["Save changes", " Save changes ", "de"],
    [
      "{n, plural, one {# file} other {# files}}",
      "{n, plural, one {# file} other {# files}}",
      "fr",
    ],
  ])("is reported: %s | %s (%s)", (...sample) => {
    expect(reportedBy("untranslated", sample)).toEqual([
      { check: "untranslated", detail: sample[0], fix: undefined },
    ]);
  });

  test.each<Sample>([
    ["{name}", "{name}", "vi"],
    ["%s: %d", "%s: %d", "vi"],
    ["URL", "URL", "vi"],
    ["iPhone 15", "iPhone 15", "vi"],
    ["https://a.example/help", "https://a.example/help", "vi"],
    ["OK <b>!</b>", "OK <b>!</b>", "vi"],
    ["Save changes", "Save changes", "en-GB"],
  ])("has nothing to translate: %s | %s (%s)", (...sample) => {
    expect(reportedBy("untranslated", sample)).toEqual([]);
  });

  test("is right when the glossary keeps every word", () => {
    const input = { source: "Night Pass", target: "Night Pass" };
    expect(failing({ ...input, glossary: [] })).toEqual(["untranslated"]);
    expect(failing({ ...input, glossary: [keep("Night Pass")] })).toEqual([]);
  });
});

test("a text several times as long as the source is reported", () => {
  const long = "Lưu tất cả các tệp ".repeat(5).trim();
  expect(reportedBy("much-longer", ["Save", long, "vi"])).toHaveLength(1);
  expect(reportedBy("much-longer", ["Save", "Lưu tất cả các tệp", "vi"])).toEqual([]);
});
