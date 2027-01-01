import { reasonOf } from "./address.ts";
import type { Editing } from "./editing.ts";
import type { Store } from "./store.ts";

const HOLD_MS = 600;
export const STILL_WITHIN_PX = 12;
const TOUCHES = ["touchstart", "touchmove", "touchend", "touchcancel"] as const;

const isField = (target: EventTarget | undefined) =>
  target instanceof HTMLElement &&
  (target.isContentEditable || /^(input|textarea|select)$/.test(target.localName));

function instanceOf(store: Store, editing: boolean | string): URL | null {
  if (editing === false || store.from === undefined) return null;
  const from = new URL(store.from, location.href);
  return editing === true ? new URL("/", from) : new URL(editing, location.href);
}

export function listenForEditing(
  store: Store,
  editing: boolean | string,
  load: () => Promise<{ edit: Editing }>,
): (() => void) | undefined {
  const instance = instanceOf(store, editing);
  if (instance === null) return undefined;
  const ended = new AbortController();
  const options = { signal: ended.signal, passive: true };
  let started: Promise<ReturnType<Editing> | undefined> | undefined;

  const start = () => {
    started ??= load()
      .then(({ edit }) => (ended.signal.aborted ? undefined : edit(store, instance, ended.signal)))
      .catch((error: unknown) => {
        store.report(`Editing did not start: ${reasonOf(error)}`);
        started = undefined;
        return undefined;
      });
    return started;
  };
  const choose = (event: Event) => void start().then((editor) => editor?.choose(event));

  window.addEventListener(
    "keydown",
    (event) => {
      if (event.key === "Alt") void start();
      const isAsked = event.altKey && event.shiftKey && event.code === "KeyE";
      if (isAsked && !isField(event.composedPath()[0])) choose(event);
    },
    options,
  );

  let held: ReturnType<typeof setTimeout> | undefined;
  let first: Touch | undefined;
  const isStill = (touch: Touch | undefined) =>
    first !== undefined &&
    touch !== undefined &&
    Math.hypot(touch.clientX - first.clientX, touch.clientY - first.clientY) < STILL_WITHIN_PX;
  for (const name of TOUCHES) {
    window.addEventListener(
      name,
      (event) => {
        const { touches } = event;
        if (name === "touchmove" && isStill(touches[0])) return;
        clearTimeout(held);
        first = touches[0];
        if (name === "touchstart" && touches.length === 2)
          held = setTimeout(choose, HOLD_MS, event);
      },
      options,
    );
  }
  return () => {
    clearTimeout(held);
    ended.abort();
  };
}
