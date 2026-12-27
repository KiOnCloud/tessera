import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { debounce } from "./use-debounced-callback";

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

test("only the last call within the wait runs, with its own arguments", () => {
  const action = vi.fn();
  const search = debounce(action, 250);

  search.call("p");
  vi.advanceTimersByTime(200);
  search.call("pa");
  vi.advanceTimersByTime(200);
  expect(action).not.toHaveBeenCalled();
  vi.advanceTimersByTime(50);
  expect(action).toHaveBeenCalledExactlyOnceWith("pa");
});

test("a flush runs the waiting call at once, and a cancel drops it", () => {
  const action = vi.fn();
  const search = debounce(action, 250);

  search.call("pay");
  search.flush();
  expect(action).toHaveBeenCalledExactlyOnceWith("pay");
  search.flush();
  vi.advanceTimersByTime(500);
  expect(action).toHaveBeenCalledTimes(1);

  search.call("order");
  search.cancel();
  vi.advanceTimersByTime(500);
  expect(action).toHaveBeenCalledTimes(1);
});
