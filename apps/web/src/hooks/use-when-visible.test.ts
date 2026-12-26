import { expect, test, vi } from "vitest";
import { watchVisibility } from "./use-when-visible";

type Report = (entries: { isIntersecting: boolean }[]) => void;

function fakeWatcher() {
  const observed: unknown[] = [];
  const reports: Report[] = [];
  const state = {
    observed,
    disconnected: false,
    report: (entries: Parameters<Report>[0]) => {
      for (const report of reports) report(entries);
    },
  };
  const create = (onChange: Report) => {
    reports.push(onChange);
    return {
      observe: (node: unknown) => {
        observed.push(node);
      },
      disconnect: () => {
        state.disconnected = true;
      },
    };
  };
  return { state, create };
}

test("the callback runs each time the element comes into view, not while it is out of view", () => {
  const { state, create } = fakeWatcher();
  const onVisible = vi.fn();
  const node = {} as Element;
  const stop = watchVisibility(node, onVisible, create);

  expect(state.observed).toEqual([node]);
  state.report([{ isIntersecting: false }]);
  expect(onVisible).not.toHaveBeenCalled();
  state.report([{ isIntersecting: true }]);
  state.report([{ isIntersecting: false }, { isIntersecting: true }]);
  expect(onVisible).toHaveBeenCalledTimes(2);

  expect(state.disconnected).toBe(false);
  stop();
  expect(state.disconnected).toBe(true);
});
