import { expect, test } from "vitest";
import { checkEdgeSpaces, checkLength, countCharacters } from "./length";

test("characters are counted as a reader sees them", () => {
  expect(countCharacters("Pay now")).toBe(7);
  expect(countCharacters("Thanh toán")).toBe(10);
  expect(countCharacters("Thanh toán".normalize("NFD"))).toBe(10);
  expect(countCharacters("支払う")).toBe(3);
  expect(countCharacters("👍🏽 ok")).toBe(4);
});

test("a translation within the limit passes and one over it does not", () => {
  expect(checkLength("Thanh toán {amount}", 24)).toEqual({
    ok: true,
    message: "19 of 24 characters.",
  });
  expect(checkLength("Thanh toán ngay bây giờ {amount}", 24)).toEqual({
    ok: false,
    message: "32 characters; the limit is 24.",
  });
});

test("leading and trailing spaces must match the source", () => {
  expect(checkEdgeSpaces("Total: ", "Tổng: ").ok).toBe(true);
  expect(checkEdgeSpaces("Total: ", "Tổng:").ok).toBe(false);
  expect(checkEdgeSpaces("Total", " Tổng").ok).toBe(false);
  expect(checkEdgeSpaces("Total\n", "Tổng\n").ok).toBe(true);
  expect(checkEdgeSpaces("", "").ok).toBe(true);
});
