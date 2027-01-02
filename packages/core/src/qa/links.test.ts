import { expect, test } from "vitest";
import { reportedBy, type Sample } from "./finding-samples";

const linkDetails = (...sample: Sample) =>
  reportedBy("links", sample).map(({ detail, fix }) =>
    fix === undefined ? [detail] : [detail, fix],
  );

test("a link written in another way is put back", () => {
  const fix = "Xem https://a.example/b.";
  expect(linkDetails("See https://a.example/b.", "Xem http://a.example/b.", "vi")).toEqual([
    ["missing https://a.example/b", fix],
    ["extra http://a.example/b", fix],
  ]);
});

test("another address, a missing one and a new one are found without a fix", () => {
  expect(linkDetails("See https://a.example/help", "Voir https://a.example/aide", "fr")).toEqual([
    ["missing https://a.example/help"],
    ["extra https://a.example/aide"],
  ]);
  expect(linkDetails("Write to help@a.example.com", "Viết cho chúng tôi", "vi")).toEqual([
    ["missing help@a.example.com"],
  ]);
  expect(linkDetails("Write to us", "Viết cho a@b.example.com", "vi")).toEqual([
    ["extra a@b.example.com"],
  ]);
  expect(
    linkDetails('<a href="https://a.example/x">A</a>', '<a href="https://a.example/y">Ă</a>', "vi"),
  ).toEqual([["missing https://a.example/x"], ["extra https://a.example/y"]]);
});

test.each<Sample>([
  ["See https://a.example/b.", "请访问https://a.example/b。", "zh"],
  ["See https://a.example/b.", "https://a.example/bを見てください。", "ja"],
  ["See https://a.example/en/help", "Siehe https://a.example/de/help", "de"],
  ["See https://en.a.example/b", "Xem https://vi.a.example/b", "vi"],
  ["See https://a.example/{id}?", "Xem https://a.example/{id}?", "vi"],
])("the same page: %s | %s (%s)", (...sample) => {
  expect(linkDetails(...sample)).toEqual([]);
});
