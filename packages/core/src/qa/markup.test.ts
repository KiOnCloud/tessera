import { expect, test } from "vitest";
import { type FaultySample, reportedBy, reportedFor, type Sample } from "./finding-samples";

test.for<FaultySample>([
  ["<b>Save</b> now", "<b>Lưu ngay", "vi", "<b>"],
  ["Save <b>now</b>", "Lưu <b>ngay", "vi", "<b>", "Lưu <b>ngay</b>"],
  ["<b>Save</b> now", "<b>Lưu</ b> ngay", "vi", "<b>", "<b>Lưu</b> ngay"],
  ["<b>Save</b> now", "<b>Lưu<b> ngay", "vi", "<b>", "<b>Lưu</b> ngay"],
  ["<b>Save</b> now", "Lưu</b> ngay", "vi", "</b>"],
  ["<b><i>Save</i></b>", "<b><i>احفظ</b></i>", "ar", "<i><b>"],
  ["Open <0>the page</0>", "Mở <0>trang", "vi", "<0>", "Mở <0>trang</0>"],
  ["<p>One</p>", "<p>Một", "vi", "<p>", "<p>Một</p>"],
])("broken tags: %s | %s (%s)", ([source, target, lang, detail, fix]) => {
  expect(reportedBy("broken-tags", [source, target, lang])).toContainEqual({
    check: "broken-tags",
    detail,
    fix,
  });
});

test.for<FaultySample>([
  ["<b>Save</b>", "Lưu", "vi", "missing <b>"],
  ["Save", "<b>Lưu</b>", "vi", "extra <b>"],
  ["One<br>Two", "Một Hai", "vi", "missing <br>"],
  ["Open <link>it</link>", "Mở nó", "vi", "missing <link>"],
  ["Save <icon/>", "Lưu", "vi", "missing <icon>"],
])("different tags: %s | %s (%s)", ([source, target, lang, detail]) => {
  expect(reportedFor([source, target, lang])).toEqual([{ check: "tags", detail, fix: undefined }]);
});

test.each<Sample>([
  ["Read <b>all</b> of <i>it</i><br>now", "<i>Alles</i> <b>jetzt</b><br/>lesen", "de"],
  ["a < b", "a < b", "de"],
  ["Usage: move <file>", "Cách dùng: move <tệp>", "vi"],
  ['See <a href="/terms">the terms</a>', 'Voir <a href="/fr/terms">les conditions</a>', "fr"],
  ["<li>One", "<li>Một", "vi"],
  ["</b> and the rest", "</b> và phần còn lại", "vi"],
])("tags in order: %s | %s (%s)", (...sample) => {
  const checks = reportedFor(sample).map(({ check }) => check);
  expect(checks).not.toContain("broken-tags");
  expect(checks).not.toContain("tags");
});
