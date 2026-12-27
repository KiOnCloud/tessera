import { describe, expect, test } from "vitest";
import { checkGlossary, findTerm, type GlossaryTerm } from "./glossary";

const keep = (term: string, caseSensitive = true): GlossaryTerm => ({
  term,
  kind: "keep",
  caseSensitive,
  translations: {},
});
const fixed = (term: string, translations: Record<string, string>): GlossaryTerm => ({
  term,
  kind: "translate",
  caseSensitive: false,
  translations,
});

describe("finding a term", () => {
  test("a term matches whole words in a language that uses spaces", () => {
    expect(findTerm("Order ready for pickup at the pickup desk", "pickup", false)).toEqual([
      { start: 16, end: 22 },
      { start: 30, end: 36 },
    ]);
    expect(findTerm("pickups and repickup", "pickup", false)).toEqual([]);
    expect(findTerm("Pickup: now", "pickup", false)).toHaveLength(1);
    expect(findTerm("Pickup: now", "pickup", true)).toEqual([]);
  });

  test("a term matches inside a sentence in Japanese, which has no spaces", () => {
    expect(findTerm("ご注文は店頭受け取りいただけます", "店頭受け取り", false)).toEqual([
      { start: 4, end: 10 },
    ]);
  });

  test("a latin term next to Japanese text still matches", () => {
    expect(findTerm("Kopi Clubに入会すると", "Kopi Club", true)).toHaveLength(1);
  });

  test("a Vietnamese term does not match inside a longer word", () => {
    expect(findTerm("để nhận tại quầy ở cửa hàng", "nhận tại quầy", false)).toHaveLength(1);
    expect(findTerm("ghi nhận", "nhậ", false)).toEqual([]);
  });

  test("characters that are special in patterns are matched as written", () => {
    expect(findTerm("Price (net) + tax", "(net) +", true)).toEqual([{ start: 6, end: 13 }]);
    expect(findTerm("anything", "  ", false)).toEqual([]);
  });
});

describe("checking a translation against the glossary", () => {
  const glossary = [
    keep("Kopi Club"),
    fixed("pickup", { vi: "nhận tại quầy", ja: "店頭受け取り" }),
  ];

  test("a term that is not in the source is not checked", () => {
    expect(checkGlossary("Your cart is empty", "Giỏ hàng trống", "vi", glossary)).toEqual([]);
  });

  test("a kept term must appear unchanged", () => {
    expect(checkGlossary("Join Kopi Club", "Tham gia Câu lạc bộ Kopi", "vi", glossary)).toEqual([
      { term: "Kopi Club", ok: false, message: 'Keep "Kopi Club" as it is; do not translate it.' },
    ]);
    expect(checkGlossary("Join Kopi Club", "Tham gia Kopi Club", "vi", glossary)).toEqual([
      { term: "Kopi Club", ok: true, message: '"Kopi Club" is kept as it is.' },
    ]);
  });

  test("a fixed translation must be used in its language", () => {
    const source = "Ready for pickup at {store}";
    expect(checkGlossary(source, "Sẵn sàng để lấy tại {store}", "vi", glossary)).toEqual([
      { term: "pickup", ok: false, message: 'Translate "pickup" as "nhận tại quầy".' },
    ]);
    expect(checkGlossary(source, "{store}で店頭受け取りいただけます", "ja", glossary)).toEqual([
      { term: "pickup", ok: true, message: '"pickup" is translated as "店頭受け取り".' },
    ]);
  });

  test("a language without a fixed translation is not checked", () => {
    expect(checkGlossary("Ready for pickup", "Bereit zur Abholung", "de", glossary)).toEqual([]);
  });

  test("text typed with combining marks matches text typed with composed letters", () => {
    const decomposed = "Sẵn sàng để nhận tại quầy".normalize("NFD");
    expect(checkGlossary("Ready for pickup", decomposed, "vi", glossary)).toMatchObject([
      { ok: true },
    ]);
  });
});
