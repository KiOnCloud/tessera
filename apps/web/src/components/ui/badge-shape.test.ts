import { expect, test } from "vitest";
import { badgePath } from "./badge-shape";

const TONES = [1, 2, 3, 4, 5, 6, 7, 8];

test("each of the eight tones has a shape of its own", () => {
  expect(new Set(TONES.map(badgePath)).size).toBe(TONES.length);
});

test("a shape stays inside the square it is drawn in", () => {
  for (const tone of TONES) {
    const numbers =
      badgePath(tone)
        .match(/\d+\.\d/g)
        ?.map(Number) ?? [];
    expect(numbers.length).toBeGreaterThan(100);
    expect(Math.min(...numbers)).toBeGreaterThanOrEqual(0);
    expect(Math.max(...numbers)).toBeLessThanOrEqual(100);
  }
});
