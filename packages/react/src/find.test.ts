import { expect, test } from "vitest";
import { createFinder, rewritten } from "./find.ts";

const finderOf = (texts: Record<string, string>, language = "vi") => {
  const finder = createFinder();
  finder.know([{ namespace: "default", language, texts: new Map(Object.entries(texts)) }]);
  return finder;
};
const keys = (finder: ReturnType<typeof createFinder>, text: string) =>
  finder.find(text).map(({ key }) => key);

test("a text is found by its words, whatever the space around them", () => {
  const finder = finderOf({ title: "Trả tiền", stop: "Dừng" });
  expect(keys(finder, "\n  Trả   tiền ")).toEqual(["title"]);
  expect(keys(finder, "Trả")).toEqual([]);
  expect(keys(finder, "  ")).toEqual([]);
});

test("a text with values is found by its words, and the values are known", () => {
  const finder = finderOf({ hi: "Chào {name}, bạn có {n, plural, other {# tin}}", any: "{name}" });
  const [match] = finder.find("Chào An, bạn có 12 tin");
  expect(match).toMatchObject({ key: "hi", values: { name: "An", n: "12" } });
  expect(keys(finder, "Chào An, bạn có vài tin")).toEqual([]);
  expect(keys(finder, "An")).toEqual([]);
});

test("each part between tags is found, and rewritten alone", () => {
  const finder = finderOf({ terms: "Xem <a>điều khoản</a> của {shop}" });
  const [link] = finder.find("điều khoản");
  const [rest] = finder.find("của Bus & Co");
  if (link === undefined || rest === undefined) throw new Error("a part was not found");
  const next = "Đọc <a>quy định</a> của {shop} nhé";
  expect(rewritten(next, link, "vi")).toBe("quy định");
  expect(rewritten(next, rest, "vi")?.trim()).toBe("của Bus & Co nhé");
  expect(rewritten("Đọc quy định", rest, "vi")).toBeNull();
});

test("what the page is known to show comes before what only has the same words", () => {
  const finder = finderOf({ menu: "Mở", door: "Mở" });
  expect(keys(finder, "Mở")).toEqual(["menu", "door"]);
  finder.see("Mở", "default", "door", "vi");
  expect(finder.find("Mở")[0]).toMatchObject({ key: "door", seen: true });
});

test("a text that the app put together is found by its known parts", () => {
  const finder = finderOf({ total: "Tổng cộng", sum: "Tổng" });
  finder.see("Tổng", "default", "sum", "vi");
  finder.see("Tổng cộng", "default", "total", "vi");
  expect(keys(finder, "Tổng cộng: 12 €")).toEqual(["total"]);
});

test("the first language that has a string names it", () => {
  const finder = createFinder();
  finder.know([
    { namespace: "default", language: "vi", texts: new Map([["a", "Một"]]) },
    {
      namespace: "default",
      language: "en",
      texts: new Map([
        ["a", "One"],
        ["b", "Two"],
      ]),
    },
  ]);
  expect(finder.find("One")).toEqual([]);
  expect(finder.find("Two")[0]).toMatchObject({ key: "b", language: "en" });
});

test("a plural is not rewritten without the number that chooses its case", () => {
  const match = { namespace: "default", key: "n", language: "en", seen: false, run: 0 };
  const text = "{n, plural, one {# file} other {# files}}";
  expect(rewritten(text, { ...match, values: {} }, "en")).toBeNull();
  expect(rewritten(text, { ...match, values: { n: "2" } }, "en")).toBe("2 files");
});
