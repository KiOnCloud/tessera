import { expect, test, vi } from "vitest";
import { textIn } from "~/i18n/text";
import {
  describeOperation,
  describeUndo,
  isSelected,
  NOTHING_SELECTED,
  PICKED_KEYS_LIMIT,
  runThroughPages,
  selectionTitle,
  skippedLines,
  toggleSelected,
} from "./bulk-model";

const t = textIn("en");

test("taking one key out of every matching key keeps the other listed keys", () => {
  const rest = toggleSelected({ kind: "all" }, "b", ["a", "b", "c"]);
  expect(["a", "b", "c"].filter((id) => isSelected(rest, id))).toEqual(["a", "c"]);
  expect(selectionTitle(t, rest)).toBe("2 keys selected");
});

test("a key can be picked and dropped, and picking stops at the limit of one request", () => {
  const one = toggleSelected(NOTHING_SELECTED, "a", []);
  expect(isSelected(one, "a")).toBe(true);
  expect(isSelected(toggleSelected(one, "a", []), "a")).toBe(false);
  const full = {
    kind: "keys",
    ids: new Set(Array.from({ length: PICKED_KEYS_LIMIT }, (_unused, index) => `k${index}`)),
  } as const;
  expect(isSelected(toggleSelected(full, "extra", []), "extra")).toBe(false);
});

test("a run adds up every page and follows the cursor", async () => {
  const next = { name: "m", id: "1" };
  const request = vi
    .fn()
    .mockResolvedValueOnce({ changed: 500, skipped: { "failed-check": 2 }, nextCursor: next })
    .mockResolvedValueOnce({ changed: 7, skipped: { "failed-check": 1 }, nextCursor: null });
  const progress = vi.fn();

  expect(await runThroughPages(t, request, progress)).toEqual({
    changed: 507,
    skipped: { "failed-check": 3 },
    stopped: null,
  });
  expect(request.mock.calls).toEqual([[null], [next]]);
  expect(progress.mock.calls).toEqual([[500], [507]]);
});

test("a run that is refused half way reports what it did before", async () => {
  const request = vi
    .fn()
    .mockResolvedValueOnce({ changed: 500, skipped: {}, nextCursor: { name: "m", id: "1" } })
    .mockRejectedValueOnce(new Error("The server is busy."));
  expect(await runThroughPages(t, request)).toEqual({
    changed: 500,
    skipped: {},
    stopped: "The server is busy.",
  });
});

test("messages name what happened in whole sentences", () => {
  expect(skippedLines(t, { "failed-check": 3, "no-translation": 1 })).toEqual([
    "1 tile has no translation yet.",
    "3 translations have an error and are left out.",
  ]);
  expect(describeOperation(t, "delete", 1)).toBe("1 key deleted.");
  expect(describeOperation(t, "somethingNew", 4)).toBe("4 changed.");
  expect(describeUndo(t, { restored: 2, kept: 0 })).toBe("Undone: 2 changes taken back.");
  expect(describeUndo(t, { restored: 0, kept: 1 })).toBe(
    "Undone: 0 changes taken back. 1 item was changed since and stays as it is.",
  );
});
