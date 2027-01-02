import { useEffect, useRef } from "react";

export type Shortcut = "Escape" | "mod+Enter";

type Keys = { key: string; ctrlKey: boolean; metaKey: boolean; altKey: boolean; shiftKey: boolean };

type ShortcutTarget = {
  addEventListener: (type: "keydown", listener: (event: KeyboardEvent) => void) => void;
  removeEventListener: (type: "keydown", listener: (event: KeyboardEvent) => void) => void;
  querySelector: (selector: string) => unknown;
};

export function matchesShortcut(event: Keys, shortcut: Shortcut): boolean {
  if (event.altKey || event.shiftKey) return false;
  const withModifier = event.ctrlKey || event.metaKey;
  return shortcut === "Escape"
    ? event.key === "Escape" && !withModifier
    : event.key === "Enter" && withModifier;
}

export function listenForShortcut(
  target: ShortcutTarget,
  shortcut: Shortcut,
  handler: () => void,
): () => void {
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.defaultPrevented || !matchesShortcut(event, shortcut)) return;
    if (target.querySelector("dialog[open], :popover-open") !== null) return;
    event.preventDefault();
    handler();
  };
  target.addEventListener("keydown", onKeyDown);
  return () => target.removeEventListener("keydown", onKeyDown);
}

export function useShortcut(shortcut: Shortcut, handler: () => void, enabled = true): void {
  const latest = useRef(handler);
  latest.current = handler;
  useEffect(() => {
    if (!enabled) return;
    return listenForShortcut(document, shortcut, () => latest.current());
  }, [shortcut, enabled]);
}
