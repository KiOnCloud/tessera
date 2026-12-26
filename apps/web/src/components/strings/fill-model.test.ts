import { expect, test } from "vitest";
import { FILL_WIDTH, type FillMarks, runPool, withMark } from "./fill-model";

function gate() {
  let open: () => void = () => {};
  const passed = new Promise<void>((resolve) => {
    open = resolve;
  });
  return { open, passed };
}

const settle = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

test("three requests run at a time", () => {
  expect(FILL_WIDTH).toBe(3);
});

test("the pool never runs more than its width at once and finishes every item", async () => {
  const gates = Array.from({ length: 7 }, gate);
  let running = 0;
  let peak = 0;
  const started: number[] = [];
  const done = runPool([0, 1, 2, 3, 4, 5, 6], 3, async (item) => {
    started.push(item);
    running += 1;
    peak = Math.max(peak, running);
    await gates[item]?.passed;
    running -= 1;
    return true;
  });

  await settle();
  expect(started).toEqual([0, 1, 2]);
  gates[1]?.open();
  await settle();
  expect(started).toEqual([0, 1, 2, 3]);
  for (const each of gates) each.open();

  expect(await done).toBe(7);
  expect(peak).toBe(3);
  expect(started).toEqual([0, 1, 2, 3, 4, 5, 6]);
});

test("an item that asks to stop lets the requests in flight finish and starts no new one", async () => {
  const others = gate();
  const started: number[] = [];
  const done = runPool([0, 1, 2, 3, 4, 5], 3, async (item) => {
    started.push(item);
    if (item === 1) return false;
    await others.passed;
    return true;
  });

  await settle();
  others.open();

  expect(await done).toBe(3);
  expect(started).toEqual([0, 1, 2]);
});

test("an item that throws stops the pool like a refusal", async () => {
  const started: number[] = [];
  await runPool([0, 1, 2, 3], 1, async (item) => {
    started.push(item);
    if (item === 1) throw new Error("offline");
    return true;
  });
  expect(started).toEqual([0, 1]);
});

test("a stop request is honoured before the next item starts", async () => {
  let stop = false;
  const started: number[] = [];
  await runPool(
    [0, 1, 2, 3, 4],
    2,
    async (item) => {
      started.push(item);
      await settle();
      stop = true;
      return true;
    },
    () => stop,
  );
  expect(started).toEqual([0, 1]);
});

test("fewer items than the width start only what there is", async () => {
  expect(await runPool([], 3, async () => true)).toBe(0);
  expect(await runPool(["only"], 3, async () => true)).toBe(1);
});

test("marking a tile leaves the rows of other keys untouched, so their rows need no repaint", () => {
  const before: FillMarks = { a: { vi: { state: "drafting" } }, b: { ja: { state: "drafting" } } };
  const after = withMark(before, { keyId: "a", lang: "ja" }, { state: "failed", reason: "why" });
  expect(after).toEqual({
    a: { vi: { state: "drafting" }, ja: { state: "failed", reason: "why" } },
    b: { ja: { state: "drafting" } },
  });
  expect(after.b).toBe(before.b);
  expect(before.a).toEqual({ vi: { state: "drafting" } });
});

test("clearing the last mark of a key removes the key", () => {
  const marks: FillMarks = { a: { vi: { state: "drafting" } } };
  expect(withMark(marks, { keyId: "a", lang: "vi" }, null)).toEqual({});
  expect(withMark(marks, { keyId: "z", lang: "vi" }, null)).toEqual(marks);
});
