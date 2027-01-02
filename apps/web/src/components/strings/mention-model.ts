export type Mentioned = { id: string; name: string };
export type Mentioning = { from: number; typed: string };

const LONGEST_NAME = 80;
const SHOWN_PEOPLE = 6;
const INSIDE_WORD = /[\p{L}\p{M}\p{N}_%+.-]$/u;

const searched = (text: string) =>
  text.normalize("NFD").replace(/\p{M}/gu, "").replace(/đ/gi, "d").toLowerCase();

export function mentionAt(text: string, caret: number): Mentioning | null {
  const before = text.slice(0, caret);
  const from = before.lastIndexOf("@");
  if (from < 0 || INSIDE_WORD.test(before.slice(0, from))) return null;
  const typed = before.slice(from + 1);
  if (typed.length > LONGEST_NAME || /^\s|\n/u.test(typed)) return null;
  return { from, typed };
}

export function peopleFor<Person extends Mentioned>(
  people: readonly Person[],
  typed: string,
): Person[] {
  const wanted = searched(typed);
  return people
    .filter(({ name }) => {
      const words = searched(name);
      return words.startsWith(wanted) || words.includes(` ${wanted}`);
    })
    .slice(0, SHOWN_PEOPLE);
}

export function withMention(
  text: string,
  { from, typed }: Mentioning,
  name: string,
): { text: string; caret: number } {
  const written = `@${name.replace(/\s+/gu, " ").trim()} `;
  const after = text.slice(from + 1 + typed.length).replace(/^ /, "");
  return { text: text.slice(0, from) + written + after, caret: from + written.length };
}
