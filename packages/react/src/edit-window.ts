import type { Name } from "./find.ts";

const VERSION = 1;
const WIDTH = 480;
const HEIGHT = 720;
const ANSWERS_WITHIN_MS = 700;
const OPENS_WITHIN_MS = 4000;

export type Press = {
  instance: URL;
  address: string;
  language: string;
  languages: readonly string[];
  strings: readonly (Name & { language: string; where: string; seen: boolean })[];
};
export type Changed = Name & { language: string; text: string };

function changeIn(data: object): Changed | null {
  const { namespace, key, language, text } = data as Record<string, unknown>;
  return typeof namespace === "string" &&
    typeof key === "string" &&
    typeof language === "string" &&
    typeof text === "string"
    ? { namespace, key, language, text }
    : null;
}

export function createEditWindow(
  hears: { changed: (change: Changed) => void; blocked: () => void; lost: () => void },
  signal: AbortSignal,
) {
  let opened: Window | null = null;
  let last: Press | null = null;
  let unanswered: ReturnType<typeof setTimeout> | undefined;

  function tell(): void {
    if (opened === null || last === null) return;
    const { instance, ...press } = last;
    opened.postMessage({ tessera: "edit", version: VERSION, ...press }, instance.origin);
  }

  function openWindow(): void {
    clearTimeout(unanswered);
    if (last === null) return;
    const left = Math.max(0, window.screenX + window.outerWidth - WIDTH - 40);
    opened = window.open(
      new URL("edit", last.instance),
      "_blank",
      `popup,width=${WIDTH},height=${HEIGHT},left=${left},top=${window.screenY + 80}`,
    );
    if (opened === null) {
      hears.blocked();
      return;
    }
    unanswered = setTimeout(() => {
      if (opened?.closed) hears.lost();
    }, OPENS_WITHIN_MS);
  }

  window.addEventListener(
    "message",
    ({ source, origin, data }) => {
      if (opened === null || source !== opened || origin !== last?.instance.origin) return;
      if (typeof data !== "object" || data === null) return;
      clearTimeout(unanswered);
      if (data.tessera === "ready") tell();
      const change = data.tessera === "changed" ? changeIn(data) : null;
      if (change !== null) hears.changed(change);
    },
    { signal },
  );
  signal.addEventListener("abort", () => clearTimeout(unanswered));

  return {
    press(press: Press): void {
      const isElsewhere = last !== null && last.instance.origin !== press.instance.origin;
      last = press;
      if (opened === null || opened.closed || isElsewhere) {
        openWindow();
        return;
      }
      opened.focus();
      tell();
      clearTimeout(unanswered);
      unanswered = setTimeout(openWindow, ANSWERS_WITHIN_MS);
    },
  };
}
