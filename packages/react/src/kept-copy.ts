import { readStrings } from "./address.ts";
import { type Files, flat, type Texts } from "./texts.ts";

type Copy = { app: string; hash: string; raw: string };

export type KeptTexts = { hash: string; texts: Texts };

const isCopy = (value: unknown): value is Copy =>
  typeof value === "object" &&
  value !== null &&
  ["app", "hash", "raw"].every((name) => typeof Reflect.get(value, name) === "string");

export function printOf(value: unknown): string {
  const text = JSON.stringify(value) ?? "";
  let hash = 0;
  for (let at = 0; at < text.length; at += 1) {
    hash = (Math.imul(hash, 31) + text.charCodeAt(at)) | 0;
  }
  return `${text.length}.${hash}`;
}

function readCopies(name: string): Map<string, Copy> {
  try {
    const stored: unknown = JSON.parse(localStorage.getItem(name) ?? "{}");
    return new Map(Object.entries(stored ?? {}).filter(([, copy]) => isCopy(copy)));
  } catch {
    return new Map();
  }
}

export function openKeptCopy(from: string) {
  const name = `tessera ${from}`;
  const copies = readCopies(name);
  return {
    textsBesides(app: Files): Map<string, KeptTexts> {
      const texts = new Map<string, KeptTexts>();
      for (const [file, { app: print, hash, raw }] of copies) {
        if (print !== printOf(app[file])) continue;
        try {
          texts.set(file, { hash, texts: flat(readStrings(raw)) });
        } catch {
          copies.delete(file);
        }
      }
      return texts;
    },
    keep(app: Files, file: string, hash: string, raw: string): void {
      copies.set(file, { app: printOf(app[file]), hash, raw });
      try {
        localStorage.setItem(name, JSON.stringify(Object.fromEntries(copies)));
      } catch {
        copies.delete(file);
      }
    },
  };
}
