import { expect, test, vi } from "vitest";
import { listenForShortcut, matchesShortcut } from "./use-shortcut";

const plain = { ctrlKey: false, metaKey: false, altKey: false, shiftKey: false };

function page(openDialog = false) {
  const events = new EventTarget();
  return {
    addEventListener: (type: "keydown", listener: (event: KeyboardEvent) => void) =>
      events.addEventListener(type, listener as EventListener),
    removeEventListener: (type: "keydown", listener: (event: KeyboardEvent) => void) =>
      events.removeEventListener(type, listener as EventListener),
    querySelector: () => (openDialog ? {} : null),
    press: (keys: Partial<typeof plain> & { key: string }) => {
      const event = Object.assign(new Event("keydown", { cancelable: true }), plain, keys);
      events.dispatchEvent(event);
      return event;
    },
  };
}

test("Escape matches alone; Enter matches only with Ctrl or Command", () => {
  expect(matchesShortcut({ ...plain, key: "Escape" }, "Escape")).toBe(true);
  expect(matchesShortcut({ ...plain, key: "Escape", ctrlKey: true }, "Escape")).toBe(false);
  expect(matchesShortcut({ ...plain, key: "Enter" }, "mod+Enter")).toBe(false);
  expect(matchesShortcut({ ...plain, key: "Enter", ctrlKey: true }, "mod+Enter")).toBe(true);
  expect(matchesShortcut({ ...plain, key: "Enter", metaKey: true }, "mod+Enter")).toBe(true);
  expect(
    matchesShortcut({ ...plain, key: "Enter", ctrlKey: true, shiftKey: true }, "mod+Enter"),
  ).toBe(false);
});

test("the handler runs for its key, the key is consumed, and it stops after cleanup", () => {
  const target = page();
  const handler = vi.fn();
  const stop = listenForShortcut(target, "Escape", handler);

  expect(target.press({ key: "a" }).defaultPrevented).toBe(false);
  expect(handler).not.toHaveBeenCalled();
  expect(target.press({ key: "Escape" }).defaultPrevented).toBe(true);
  expect(handler).toHaveBeenCalledTimes(1);

  stop();
  target.press({ key: "Escape" });
  expect(handler).toHaveBeenCalledTimes(1);
});

test("a key another control already handled, or pressed inside an open dialog, is left alone", () => {
  const handler = vi.fn();
  const target = page();
  target.addEventListener("keydown", (event) => event.preventDefault());
  listenForShortcut(target, "Escape", handler);
  target.press({ key: "Escape" });
  expect(handler).not.toHaveBeenCalled();

  const withDialog = page(true);
  listenForShortcut(withDialog, "Escape", handler);
  expect(withDialog.press({ key: "Escape" }).defaultPrevented).toBe(false);
  expect(handler).not.toHaveBeenCalled();
});
