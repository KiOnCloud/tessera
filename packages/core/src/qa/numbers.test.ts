import { expect, test } from "vitest";
import { type FaultySample, reportedBy, type Sample } from "./finding-samples";

test.for<FaultySample>([
  ["Up to 25 files", "Tối đa 20 tệp", "vi", "missing 25"],
  ["1,000 files", "100 Dateien", "de", "missing 1,000"],
  ["Version 1.2.3", "Version 1.2.4", "de", "missing 1.2.3"],
  ["Since 2019", "منذ ٢٠١٨", "ar", "missing 2019"],
  ["Since 2019", "ตั้งแต่ปี ๒๐๑๘", "th", "missing 2019"],
  ["5 files", "ファイル", "ja", "missing 5"],
  ["1 file", "Datei", "de", "missing 1"],
])("a missing number: %s | %s (%s)", ([source, target, lang, detail]) => {
  expect(reportedBy("numbers", [source, target, lang])).toEqual([
    { check: "numbers", detail, fix: undefined },
  ]);
});

test.each<Sample>([
  ["1,000 files", "1.000 Dateien", "de"],
  ["1,000 files", "1\u202F000 fichiers", "fr"],
  ["1,000 files", "1 000 plików", "pl"],
  ["1,234.5 MB", "1.234,5 MB", "es"],
  ["100,000 files", "1,00,000 फ़ाइलें", "hi"],
  ["10,000 files", "1万個のファイル", "ja"],
  ["12,345 files", "1万2345個のファイル", "ja"],
  ["100 million users", "1億人のユーザー", "ja"],
  ["100,000 files", "10万个文件", "zh"],
  ["3 days", "三天", "zh"],
  ["2019", "٢٠١٩", "ar"],
  ["1,200.5 files", "١٬٢٠٠٫٥ ملف", "ar"],
  ["2 files", "ملفان", "ar"],
  ["Page 5", "पृष्ठ ५", "hi"],
  ["Page 5", "หน้า ๕", "th"],
  ["1 file", "Ein Ordner", "de"],
  ["1 file", "một tệp", "vi"],
  ["0 results", "Aucun résultat", "fr"],
  ["The 3rd file", "Die dritte Datei", "de"],
  ["12/24/2026", "24.12.2026", "de"],
  ["Starts at 2:30 PM", "Beginnt um 14:30 Uhr", "de"],
  ["Closes at 12:30 AM", "Schließt um 0:30 Uhr", "de"],
  ["Opens at 5:00 PM", "Öffnet um 17 Uhr", "de"],
  ["Open 24/7", "Rund um die Uhr geöffnet", "de"],
  ["Over 2 billion users", "Más de 2000 millones de usuarios", "es"],
  ["E2E tests", "Kiểm thử đầu cuối", "vi"],
  ["Hello {0} and %1$s", "Xin chào {0} và %1$s", "vi"],
])("the same number: %s | %s (%s)", (...sample) => {
  expect(reportedBy("numbers", sample)).toEqual([]);
});

test("a number inside a placeholder, a tag or a link is not a number of the text", () => {
  const source = '<h1 id="4">Hi {user2}</h1> see https://a.example/2024';
  expect(reportedBy("numbers", [source, "Chào", "vi"])).toEqual([]);
});

test.each<Sample>([
  [
    "{n, plural, one {1 file} other {{n} files}}",
    "{n, plural, one {{n} файл} few {{n} файла} many {{n} файлов} other {{n} файла}}",
    "ru",
  ],
  ["{n, plural, one {1 file} other {{n} files}}", "{n, plural, other {{n} 件のファイル}}", "ja"],
  [
    "{n, plural, =1 {1 file} other {# files}}",
    "{n, plural, one {ein Ordner} other {# Ordner}}",
    "de",
  ],
])("the number of a plural branch is printed or is a word: %s | %s", (...sample) => {
  expect(reportedBy("numbers", sample, "icu")).toEqual([]);
});

test("another number of a plural branch is still missed", () => {
  const source = "{n, plural, one {1 file of 5} other {# files of 5}}";
  const target = "{n, plural, one {# Datei} other {# Dateien}}";
  expect(reportedBy("numbers", [source, target, "de"], "icu")).toMatchObject([
    { detail: "missing 5" },
  ]);
});
