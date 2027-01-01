import { expect, test } from "vitest";
import { type FaultySample, reportedBy, reportedFor, type Sample } from "./finding-samples";

test.for<FaultySample>([
  ["Saved.", "Đã lưu", "vi", "missing .", "Đã lưu."],
  ["Saved.", "保存しました", "ja", "missing 。", "保存しました。"],
  ["Saved.", "保存しました.", "ja", ". should be 。", "保存しました。"],
  ["Saved.", "已保存", "zh-Hans", "missing 。", "已保存。"],
  ["It is saved.", "यह सहेजा गया", "hi", "missing ।", "यह सहेजा गया।"],
  ["Name:", "Nom", "fr", "missing :", "Nom\u00A0:"],
  ["Saved!", "Enregistré", "fr", "missing !", "Enregistré\u202F!"],
  ["Saved!", "Enregistré", "fr-CA", "missing !", "Enregistré!"],
  ["Loading…", "Wird geladen", "de", "missing …", "Wird geladen…"],
  ["Save all", "Alles speichern!", "de", "extra !", "Alles speichern"],
  ["Is it done! 🎉", "Alles fertig 🎉", "de", "missing !", "Alles fertig! 🎉"],
  ["<b>Saved.</b>", "<b>Đã lưu</b>", "vi", "missing .", "<b>Đã lưu.</b>"],
  ["Saved.", "Đã lưu!", "vi", "! instead of .", "Đã lưu."],
  ["Delete it?", "Supprimer", "fr", "missing ?"],
  ["Delete it?", "هل تريد الحذف", "ar", "missing ؟"],
  ["Delete it?", "هل تريد الحذف?", "ar", "? should be ؟", "هل تريد الحذف؟"],
  ["Delete it?", "Να διαγραφεί?", "el", "? should be ;", "Να διαγραφεί;"],
  ["Is it gone?", "Eliminado?", "es", "missing ¿", "¿Eliminado?"],
  ["Wait! Is it gone?", "¡Espera! Eliminado", "es", "missing ?"],
])("a wrong mark: %s | %s (%s)", ([source, target, lang, detail, fix]) => {
  expect(reportedBy("punctuation", [source, target, lang])).toEqual([
    { check: "punctuation", detail, fix },
  ]);
});

test.each<Sample>([
  ["Saved.", "保存しました。", "ja"],
  ["Saved!", "保存しました。", "ja"],
  ["Delete it?", "削除しますか？", "ja"],
  ["Delete it?", "削除しますか", "ja"],
  ["Name:", "名前：", "ja"],
  ["Enter a number", "数字を入力してください。", "ja"],
  ["Saved.", "已保存。", "zh"],
  ["Delete it?", "要删除吗？", "zh"],
  ["Saved.", "저장했습니다.", "ko"],
  ["Saved.", "บันทึกแล้ว", "th"],
  ["Delete it?", "ลบไหม", "th"],
  ["Delete it?", "Supprimer ?", "fr"],
  ["Delete it?", "Supprimer\u202F?", "fr"],
  ["Note:", "Remarque\u00A0:", "fr"],
  ["Saved!", "Enregistré !", "fr"],
  ["One; two;", "Un ; deux ;", "fr"],
  ["Delete it?", "هل تريد الحذف؟", "ar"],
  ["Hello,", "مرحبًا،", "ar"],
  ["Saved.", "تم الحفظ.", "ar"],
  ["Saved.", "محفوظ ہو گیا۔", "ur"],
  ["Delete it?", "Xóa mục này?", "vi"],
  ["Delete it?", "Να διαγραφεί;", "el"],
  ["Are you sure?", "Համոզվա՞ծ եք", "hy"],
  ["Hi! Delete it?", "¡Hola! ¿Eliminar?", "es"],
  ["Loading...", "読み込み中…", "ja"],
  ["It is called “Home.”", "Es heißt „Start“.", "de"],
  ["5 min", "5 Min.", "de"],
  ["Apples, pears, etc.", "Táo, lê, v.v", "vi"],
  ["The 3rd", "3.", "de"],
  ["Hello Ana,", "Witaj, Ana!", "pl"],
  ["Hi :)", "Chào :)", "vi"],
  ["...", "...", "vi"],
])("a right mark: %s | %s (%s)", (...sample) => {
  expect(reportedBy("punctuation", sample)).toEqual([]);
});

test("a sentence that ends inside plural branches is fixed in each branch", () => {
  const source = "{n, plural, one {# file was deleted.} other {# files were deleted.}}";
  const target = "{n, plural, one {# Datei wurde gelöscht} other {# Dateien wurden gelöscht}}";
  expect(reportedFor([source, target, "de"], "icu")).toEqual([
    {
      check: "punctuation",
      detail: "missing .",
      fix: "{n, plural, one {# Datei wurde gelöscht.} other {# Dateien wurden gelöscht.}}",
    },
  ]);
});
