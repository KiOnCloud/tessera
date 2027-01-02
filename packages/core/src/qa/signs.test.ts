import { expect, test } from "vitest";
import { type FaultySample, reportedBy, type Sample } from "./finding-samples";

test.for<FaultySample>([
  ["Save 5%", "Tiết kiệm 5", "vi", "missing %"],
  ["From €5", "Ab 5", "de", "missing €"],
  ["5 + 3", "5 và 3", "vi", "missing +"],
  ["🎉 Done", "Xong", "vi", "missing 🎉", "🎉 Xong"],
  ["Done ✅", "Xong", "vi", "missing ✅", "Xong ✅"],
  ["© Ana and friends", "Ana và bạn bè", "vi", "missing ©", "© Ana và bạn bè"],
  ["Done", "Xong 👨‍👩‍👧", "vi", "extra 👨‍👩‍👧"],
  ["%d%% done", "%d% hoàn tất", "vi", "% should be %%", "%d%% hoàn tất"],
])("signs differ: %s | %s (%s)", ([source, target, lang, detail, fix]) => {
  expect(reportedBy("symbols", [source, target, lang])).toEqual([
    { check: "symbols", detail, fix },
  ]);
});

test.each<Sample>([
  ["Next →", "التالي ←", "ar"],
  ["$5", "5 $", "fr"],
  ["$5", "5 đô la", "vi"],
  ["5%", "٥٪", "ar"],
  ["5% done", "%5 tamamlandı", "tr"],
  ["5%", "5％", "ja"],
  ["100%", "百分之百", "zh"],
  ["5%", "5 phần trăm", "vi"],
  ["¥500", "500円", "ja"],
  ["20 °C", "20℃", "ja"],
  ["1920×1080", "1920x1080", "vi"],
  ["$5 a month", "5 € im Monat", "de"],
  ["⬅️ Back", "⬅ Quay lại", "vi"],
  ["Saved %s", "Đã lưu % s", "vi"],
])("signs agree: %s | %s (%s)", (...sample) => {
  expect(reportedBy("symbols", sample)).toEqual([]);
});
