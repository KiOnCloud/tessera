import { isChoice, type Message, parseMessage } from "./message.ts";
import { asText, showMessage } from "./show-message.ts";
import type { Known } from "./store.ts";

export type Name = { namespace: string; key: string };
export type Match = Name & {
  language: string;
  seen: boolean;
  run: number | null;
  values: Readonly<Record<string, string>>;
};

type Hole = { name: string; hasDigits: boolean };
type Bit = string | Hole;
type Way = (Bit | null)[];
type Shape = { run: readonly Bit[]; weight: number; match: Match };

const TAG = /<\/?[A-Za-z][\w.-]*\s*\/?>/;
const EVERY_TAG = new RegExp(TAG, "g");
const MOST_WAYS = 64;
const MOST_MATCHES = 20;
const MOST_SEEN = 5000;

const tidy = (text: string) => text.replace(/\s+/g, " ").trim();
const letters = (text: string) => text.replace(/[^\p{L}]/gu, "").length;
export const idOf = ({ namespace, key }: Name) => JSON.stringify([namespace, key]);
export const isSame = (a: Name, b: Name) => a.namespace === b.namespace && a.key === b.key;

function waysOf(message: Message, counted = ""): Way[] {
  let ways: Way[] = [[]];
  const follow = (next: readonly Way[]) => {
    ways = ways.flatMap((way) => next.map((more) => [...way, ...more])).slice(0, MOST_WAYS);
  };
  for (const part of message) {
    if (typeof part === "string") {
      follow([part.split(TAG).flatMap((text, at): Way => (at === 0 ? [text] : [null, text]))]);
    } else if (isChoice(part)) {
      const inner = part.is === "select" ? counted : part.name;
      follow([...part.cases.values()].flatMap((one) => waysOf(one, inner)));
    } else if (part.is === "count") follow([[{ name: counted, hasDigits: true }]]);
    else follow([[{ name: part.name, hasDigits: part.is !== "value" }]]);
  }
  return ways;
}

function runsOf(way: Way): Bit[][] {
  const runs: Bit[][] = [[]];
  for (const bit of way) {
    const run = runs.at(-1) ?? [];
    const before = run.at(-1);
    if (bit === null) runs.push([]);
    else if (typeof bit === "string" && typeof before === "string")
      run[run.length - 1] = before + bit;
    else if (bit !== "") run.push(bit);
  }
  return runs.map((run) =>
    run
      .map((bit, at) => {
        if (typeof bit !== "string") return bit;
        const spaced = bit.replace(/\s+/g, " ");
        const started = at === 0 ? spaced.trimStart() : spaced;
        return at === run.length - 1 ? started.trimEnd() : started;
      })
      .filter((bit) => bit !== ""),
  );
}

function valuesIn(run: readonly Bit[], text: string): Record<string, string> | null {
  const values: Record<string, string> = {};
  let at = 0;
  for (const [index, bit] of run.entries()) {
    if (typeof bit === "string") {
      if (!text.startsWith(bit, at)) return null;
      at += bit.length;
      continue;
    }
    const next = run[index + 1];
    let end = text.length;
    if (typeof next === "string") {
      const isLast = index + 2 === run.length;
      end = isLast
        ? text.endsWith(next)
          ? text.length - next.length
          : -1
        : text.indexOf(next, at + 1);
    }
    if (end <= at) return null;
    const value = text.slice(at, end);
    if (bit.hasDigits && !/\p{Nd}/u.test(value)) return null;
    values[bit.name] = value;
    at = end;
  }
  return at === text.length ? values : null;
}

export function createFinder() {
  const seen = new Map<string, Map<string, Match>>();
  let whole = new Map<string, Match[]>();
  let shapes: Shape[] = [];
  const found = new Map<string, Match[]>();

  function learn(name: Name, language: string, text: string): void {
    const message = parseMessage(text);
    const match = (run: number): Match => ({ ...name, language, seen: false, run, values: {} });
    const put = (words: string, run: number) => {
      const same = whole.get(words) ?? [];
      if (!same.some((one) => isSame(one, name))) whole.set(words, [...same, match(run)]);
    };
    if (message === null || TAG.test(text)) put(tidy(text), 0);
    for (const way of message === null ? [] : waysOf(message)) {
      for (const [index, run] of runsOf(way).entries()) {
        const words = run.filter((bit) => typeof bit === "string").join("");
        if (run.length === 1 && words !== "") put(words, index);
        else if (letters(words) > 1) {
          shapes.push({ run, weight: words.length, match: match(index) });
        }
      }
    }
  }

  function look(words: string): Match[] {
    const matches = [...(seen.get(words)?.values() ?? [])];
    const add = (match: Match) => {
      const at = matches.findIndex((one) => isSame(one, match));
      if (at < 0) matches.push(match);
      else matches[at] = { ...match, seen: matches[at]?.seen ?? false };
    };
    for (const match of whole.get(words) ?? []) add(match);
    if (matches.length === 0) {
      const parts = [...seen.keys()].filter(
        (part) => part.length > 1 && letters(part) > 0 && words.includes(part),
      );
      const widest = parts.filter(
        (part) => !parts.some((one) => one !== part && one.includes(part)),
      );
      widest.sort((a, b) => words.indexOf(a) - words.indexOf(b));
      for (const part of widest) for (const match of seen.get(part)?.values() ?? []) add(match);
    }
    if (matches.length === 0) {
      for (const { run, match } of shapes) {
        const values = valuesIn(run, words);
        if (values !== null) add({ ...match, values });
      }
    }
    return matches.slice(0, MOST_MATCHES);
  }

  return {
    see(text: string, namespace: string, key: string, language: string): void {
      const words = tidy(text);
      if (words === "") return;
      const name = { namespace, key };
      const same = seen.get(words) ?? new Map<string, Match>();
      if (same.get(idOf(name))?.language === language) return;
      same.set(idOf(name), { ...name, language, seen: true, run: null, values: {} });
      seen.set(words, same);
      const [oldest] = seen.keys();
      if (seen.size > MOST_SEEN && oldest !== undefined) seen.delete(oldest);
      found.clear();
    },

    know(files: readonly Known[]): void {
      whole = new Map();
      shapes = [];
      found.clear();
      const had = new Set<string>();
      for (const { namespace, language, texts } of files) {
        for (const [key, text] of texts) {
          const name = { namespace, key };
          if (!had.has(idOf(name))) learn(name, language, text);
          had.add(idOf(name));
        }
      }
      shapes.sort((a, b) => b.weight - a.weight);
    },

    find(text: string): readonly Match[] {
      const words = tidy(text);
      if (words === "") return [];
      const known = found.get(words) ?? look(words);
      found.set(words, known);
      return known;
    },
  };
}

function namesIn(message: Message, onlyChoosing: boolean): string[] {
  return message.flatMap((part) => {
    if (typeof part === "string" || part.is === "count") return [];
    if (!isChoice(part)) return onlyChoosing ? [] : [part.name];
    return [part.name, ...[...part.cases.values()].flatMap((one) => namesIn(one, onlyChoosing))];
  });
}

export function rewritten(text: string, { run, values }: Match, language: string): string | null {
  const message = parseMessage(text);
  if (run === null || message === null) return run === 0 ? text : null;
  const isGone = (name: string) => !Object.hasOwn(values, name);
  if (namesIn(message, true).some(isGone)) return null;
  const words = asText(showMessage(message, values, { language })).split(EVERY_TAG)[run];
  const isOpen = namesIn(message, false).some(
    (name) => isGone(name) && words?.includes(`{${name}}`),
  );
  return words === undefined || isOpen ? null : words;
}
