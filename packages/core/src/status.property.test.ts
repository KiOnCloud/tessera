import * as fc from "fast-check";
import { expect, test } from "vitest";
import { approve, type Cell, ORIGINS, saveDraft, sourceChanged, type Transition } from "./status";

type Step =
  | { kind: "save"; text: string; origin: (typeof ORIGINS)[number] }
  | { kind: "approve"; text: string | undefined; allowed: boolean; blocked: boolean }
  | { kind: "source" };

const text = fc.oneof(fc.constantFrom("", " ", "Xin chào", "Hallo"), fc.string({ maxLength: 12 }));

const step: fc.Arbitrary<Step> = fc.oneof(
  fc.record({ kind: fc.constant("save" as const), text, origin: fc.constantFrom(...ORIGINS) }),
  fc.record({
    kind: fc.constant("approve" as const),
    text: fc.option(text, { nil: undefined }),
    allowed: fc.boolean(),
    blocked: fc.boolean(),
  }),
  fc.record({ kind: fc.constant("source" as const) }),
);

function apply(cell: Cell, next: Step): Transition {
  if (next.kind === "save") return saveDraft(cell, next.text, next.origin);
  if (next.kind === "source") return sourceChanged(cell);
  return approve(cell, {
    text: next.text,
    allowed: next.allowed,
    blockingErrors: next.blocked ? ["A check failed."] : [],
  });
}

test("no sequence of actions leaves a tile approved and stale, or approved and empty", async () => {
  await fc.assert(
    fc.property(fc.array(step, { maxLength: 40 }), (steps) => {
      let cell: Cell = null;
      for (const next of steps) {
        const result = apply(cell, next);
        if (!result.ok) continue;
        cell = result.cell;
        if (cell?.status === "approved") {
          expect(cell.stale).toBe(false);
          expect(cell.text.trim()).not.toBe("");
        }
      }
    }),
  );
});

test("history grows by one entry exactly when an action changes the translation", async () => {
  await fc.assert(
    fc.property(fc.array(step, { maxLength: 40 }), (steps) => {
      let cell: Cell = null;
      let changes = 0;
      let recorded = 0;
      for (const next of steps) {
        const result = apply(cell, next);
        if (!result.ok) continue;
        if (JSON.stringify(result.cell) !== JSON.stringify(cell)) changes++;
        recorded += result.history.length;
        cell = result.cell;
      }
      expect(recorded).toBe(changes);
    }),
  );
});

test("a refused action never carries a new state", async () => {
  await fc.assert(
    fc.property(fc.array(step, { maxLength: 20 }), step, (steps, last) => {
      let cell: Cell = null;
      for (const next of steps) {
        const result = apply(cell, next);
        if (result.ok) cell = result.cell;
      }
      const result = apply(cell, last);
      if (!result.ok) {
        expect(result).toEqual({ ok: false, reason: expect.any(String) });
      }
    }),
  );
});
