import { expect, test } from "vitest";
import { createReadLimit } from "./read-limit";

test("one network is stopped at the limit, others are not, and the next minute starts again", async () => {
  let time = 60_000;
  const allows = createReadLimit(2, () => time);

  expect([await allows("a"), await allows("a"), await allows("a")]).toEqual([true, true, false]);
  expect(await allows("b")).toBe(true);
  time += 60_000;
  expect(await allows("a")).toBe(true);
});
