const OPEN = "\uE000";
const CLOSE = "\uE001";
const MARKS = /[\uE000\uE001]/gu;
const NAMED = /\uE000([^\uE000\uE001]*)\uE001/u;
const INSIDE_WORD = /[\p{L}\p{M}\p{N}_%+.-]$/u;
const GOES_ON = /^[\p{L}\p{M}\p{N}_]/u;

export const WHOLE_STRING = "";
export const SOMEONE = "someone";
export const COMMENT_MAX_LENGTH = 5000;
export const MAX_MENTIONS = 20;
export const MAX_ANSWERS = 100;
export const NOTIFICATION_KINDS = ["mention", "answer", "comment"] as const;
export type NotificationKind = (typeof NOTIFICATION_KINDS)[number];

export type Nameable = { id: string; name: string; inside: boolean };
export type NamedComment = {
  stored: string;
  people: string[];
  outside: string[];
  unclear: string[];
};
export type CommentPart = { kind: "text"; text: string } | { kind: "person"; id: string };

export function cleanComment(typed: string): string {
  return typed
    .replace(/\r\n?|[\u2028\u2029]/g, "\n")
    .replace(/[^\P{Cc}\n\t]|\p{Cs}/gu, "")
    .replace(MARKS, "")
    .normalize("NFC")
    .trim();
}

const plain = (name: string) => name.normalize("NFC").replace(/\s+/gu, " ").trim();
const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

const standsAt = (text: string, at: number, name: string) =>
  name !== "" &&
  same(text.slice(at, at + name.length), name) &&
  !GOES_ON.test(text.slice(at + name.length));

export function namePeople(
  text: string,
  known: readonly Nameable[],
  meant: readonly string[] = [],
): NamedComment {
  const candidates = known
    .map((person) => ({ ...person, name: plain(person.name) }))
    .sort((a, b) => b.name.length - a.name.length);
  const waiting = [...meant];
  const people = new Set<string>();
  const outside = new Set<string>();
  const unclear = new Set<string>();

  const pick = (fits: readonly Nameable[]): Nameable | undefined => {
    const picked = waiting.find((id) => fits.some((person) => person.id === id));
    if (picked !== undefined) {
      waiting.splice(waiting.indexOf(picked), 1);
      return fits.find((person) => person.id === picked);
    }
    const inside = fits.filter((person) => person.inside);
    return inside.length === 1 ? inside[0] : inside.length === 0 ? fits[0] : undefined;
  };

  let stored = "";
  let from = 0;
  for (const { index } of text.matchAll(/@/g)) {
    if (index < from || INSIDE_WORD.test(text.slice(0, index))) continue;
    const longest = candidates.find(({ name }) => standsAt(text, index + 1, name));
    if (longest === undefined) continue;
    const fits = candidates.filter(({ name }) => same(name, longest.name));
    const person = pick(fits);
    if (person === undefined) unclear.add(longest.name);
    else if (!person.inside) outside.add(person.name);
    else {
      people.add(person.id);
      stored += `${text.slice(from, index)}${OPEN}${person.id}${CLOSE}`;
      from = index + 1 + longest.name.length;
    }
  }
  return {
    stored: stored + text.slice(from),
    people: [...people],
    outside: [...outside],
    unclear: [...unclear],
  };
}

export function commentParts(stored: string): CommentPart[] {
  return stored
    .split(NAMED)
    .map(
      (piece, index): CommentPart =>
        index % 2 === 0 ? { kind: "text", text: piece } : { kind: "person", id: piece },
    )
    .filter((part) => part.kind === "person" || part.text !== "");
}

export const spokenComment = (stored: string, nameOf: (id: string) => string): string =>
  commentParts(stored)
    .map((part) => (part.kind === "text" ? part.text : `@${nameOf(part.id)}`))
    .join("");
