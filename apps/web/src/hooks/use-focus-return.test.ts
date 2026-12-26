import { expect, test, vi } from "vitest";
import { returnFocus } from "./use-focus-return";

test("while something is open its opener is remembered and nothing is focused", () => {
  const find = vi.fn();
  expect(returnFocus(null, "tile-1", find)).toBe("tile-1");
  expect(returnFocus("tile-1", "tile-2", find)).toBe("tile-2");
  expect(find).not.toHaveBeenCalled();
});

test("closing gives focus back to the last opener, once, without scrolling the page", () => {
  const opener = { focus: vi.fn() };
  const find = vi.fn((id: string) => (id === "tile-2" ? opener : null));

  expect(returnFocus("tile-2", null, find)).toBeNull();
  expect(opener.focus).toHaveBeenCalledWith({ preventScroll: true });
  expect(returnFocus(null, null, find)).toBeNull();
  expect(opener.focus).toHaveBeenCalledTimes(1);
});

test("an opener that left the page is skipped", () => {
  expect(returnFocus("tile-gone", null, () => null)).toBeNull();
});
