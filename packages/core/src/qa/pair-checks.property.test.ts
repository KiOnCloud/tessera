import * as fc from "fast-check";
import { expect, test } from "vitest";
import { type CheckId, type ChecksInput, runChecks } from "./index";
import { PLACEHOLDER_SYNTAXES } from "./placeholders";

const languages = ["vi", "de", "fr", "ja", "zh", "ar", "th", "pl", "es", "el", "tr", "en", "xx"];
const language = fc.constantFrom(...languages);
const syntax = fc.constantFrom(...PLACEHOLDER_SYNTAXES);

const fragment = fc.constantFrom(
  ..."Save file Lưu của của tệp Datei die die Le fichier 保存 しました。 ファイル 已保存 احفظ الملف؟ บันทึก".split(
    " ",
  ),
  ..."1 25 1,000.5 1.000,5 ٢٠١٩ 24/7 2:30 PM 1万 1st".split(" "),
  ...". ! ? … : ; , 。 ？ ¿ ¡ ( ) （ ） [ ] « » “ ” ' \" - :)".split(" "),
  ..."% %% € $5 + = → 🎉 © • ° & &nbsp; \\n".split(" "),
  ..."{name} {{name}} {n, number} %s %d %1$s %@ { } # $t(key) %(name)s".split(" "),
  ..."<b> </b> <br> <br/> <0> </0> <link> </link> </ b> <x/> <a".split(" "),
  ..."https://a.example/en www.a.example help@a.example.com".split(" "),
  ...[" ", "  ", "\u00A0", "\u202F", "\n", "\t", "a  b", "SHOUTED WORDS"],
  "{n, plural, one {# file} other {# files}}",
  "{n, plural, =0 {no files} one {1 file.} few {# <b>files</b>} other {{n} files  (# left)}}",
  "{who, select, she {She has {n, plural, other {# files}}} other {They left}}",
  "{n, selectordinal, one {#st} other {#th}}",
  "{n, plural, offset:1 eins {x} other {y}}",
);
const text = fc
  .array(fragment, { minLength: 1, maxLength: 8 })
  .chain((parts) => fc.constantFrom(" ", "").map((separator) => parts.join(separator)));

const checksOfOneText: readonly CheckId[] = ["untranslated", "missing-plural-forms"];

const failing = (input: ChecksInput) => runChecks(input).filter(({ ok }) => !ok);

test("a text compared with itself has no finding of a comparing check", async () => {
  await fc.assert(
    fc.property(
      fc.oneof(text, fc.string(), fc.string({ unit: "grapheme" })),
      language,
      fc.option(language, { nil: undefined }),
      syntax,
      (sample, lang, sourceLang, placeholders) => {
        const found = failing({
          source: sample,
          target: sample,
          lang,
          sourceLang,
          glossary: [],
          syntax: placeholders,
        });
        expect(found.filter(({ check }) => !checksOfOneText.includes(check))).toEqual([]);
      },
    ),
    { numRuns: 1000 },
  );
});

test("a fix removes its finding and adds no other", async () => {
  let fixes = 0;
  await fc.assert(
    fc.property(text, text, language, syntax, (source, target, lang, placeholders) => {
      const input: ChecksInput = { source, target, lang, glossary: [], syntax: placeholders };
      const before = failing(input);
      const known = new Set(before.map(({ id }) => id));
      for (const { id, fix } of before) {
        if (fix === undefined) continue;
        fixes++;
        expect(fix).not.toBe(target);
        const after = failing({ ...input, target: fix }).map((check) => check.id);
        expect(after).not.toContain(id);
        expect(after.filter((other) => !known.has(other))).toEqual([]);
      }
    }),
    { numRuns: 2000 },
  );
  expect(fixes).toBeGreaterThan(200);
});

test("no text, language or setting makes the checks throw", async () => {
  const anything = fc.oneof(text, fc.string({ unit: "binary" }), fc.string({ unit: "grapheme" }));
  await fc.assert(
    fc.property(
      anything,
      anything,
      fc.oneof(language, fc.string()),
      fc.oneof(language, fc.string()),
      syntax,
      fc.option(fc.nat(50)),
      (source, target, lang, sourceLang, placeholders, maxLength) => {
        runChecks({
          source,
          target,
          lang,
          sourceLang,
          maxLength,
          glossary: [{ term: source, kind: "keep", caseSensitive: false, translations: {} }],
          syntax: placeholders,
          ignored: [{ check: "numbers", detail: target }],
        });
      },
    ),
    { numRuns: 1000 },
  );
});

const goodTranslations: Record<string, Record<string, string>> = {
  "Your changes were saved. You can close this page.": {
    ar: "تم حفظ تغييراتك. يمكنك إغلاق هذه الصفحة.",
    de: "Deine Änderungen wurden gespeichert. Du kannst diese Seite schließen.",
    fr: "Vos modifications ont été enregistrées. Vous pouvez fermer cette page.",
    ja: "変更を保存しました。このページを閉じてもかまいません。",
    th: "บันทึกการเปลี่ยนแปลงแล้ว คุณปิดหน้านี้ได้",
    vi: "Đã lưu các thay đổi của bạn. Bạn có thể đóng trang này.",
    zh: "您的更改已保存。您可以关闭此页面。",
  },
  "Delete “{name}” (1,200 files)?": {
    ar: "هل تريد حذف «{name}» (١٬٢٠٠ ملف)؟",
    de: "„{name}“ löschen (1.200 Dateien)?",
    fr: "Supprimer «\u00A0{name}\u00A0» (1\u202F200 fichiers)\u202F?",
    ja: "「{name}」（1,200件のファイル）を削除しますか？",
    th: "ลบ “{name}” (๑,๒๐๐ ไฟล์) ไหม",
    vi: "Xóa “{name}” (1.200 tệp)?",
    zh: "删除“{name}”（1,200 个文件）？",
  },
  "Warning: 50% of 10 GB used!": {
    ar: "تحذير: تم استخدام ٥٠٪ من ١٠ غيغابايت!",
    de: "Achtung: 50\u00A0% von 10\u00A0GB belegt!",
    fr: "Attention\u00A0: 50\u00A0% de 10\u00A0Go utilisés\u202F!",
    ja: "警告：10 GBの50％を使用しています！",
    th: "คำเตือน: ใช้ไปแล้ว 50% จาก 10 GB!",
    vi: "Cảnh báo: đã dùng 50% trong 10 GB!",
    zh: "警告：已使用 10 GB 的 50％！",
  },
  "{count, plural, one {# file was moved.} other {# files were moved.}}": {
    ar: "{count, plural, zero {لم يُنقل أي ملف.} one {نُقل ملف واحد.} two {نُقل ملفان.} few {نُقلت # ملفات.} many {نُقل # ملفًا.} other {نُقل # ملف.}}",
    de: "{count, plural, one {# Datei wurde verschoben.} other {# Dateien wurden verschoben.}}",
    fr: "{count, plural, one {# fichier a été déplacé.} other {# fichiers ont été déplacés.}}",
    ja: "{count, plural, other {#件のファイルを移動しました。}}",
    th: "{count, plural, other {ย้ายแล้ว # ไฟล์}}",
    vi: "{count, plural, other {Đã chuyển # tệp.}}",
    zh: "{count, plural, other {已移动 # 个文件。}}",
  },
};

for (const [source, translations] of Object.entries(goodTranslations)) {
  for (const [lang, target] of Object.entries(translations)) {
    test(`a good translation has no finding: ${source} (${lang})`, () => {
      expect(failing({ source, target, lang, glossary: [], syntax: "json" })).toEqual([]);
    });
  }
}
