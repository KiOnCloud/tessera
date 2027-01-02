export const TAG_MAX_LENGTH = 60;
export const TAGS_PER_KEY = 20;
export const TAGS_PER_PROJECT = 500;
export const TAGS_PER_FILTER = 50;

export type TagPatterns = { names: string[]; starts: string[] };
export type TagFilter = { any: TagPatterns; none: TagPatterns };

export class TagError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "TagError";
  }
}

const TAG_RULE = `A tag has 1 to ${TAG_MAX_LENGTH} characters, does not start with a hyphen, and holds no comma, asterisk or control character.`;
const FORBIDDEN = /[,*\p{Cc}\p{Cs}]/u;

export const foldTag = (tag: string): string =>
  tag.replace(/[A-Z]/g, (letter) => letter.toLowerCase());

const maySpell = (text: string) =>
  text.length <= TAG_MAX_LENGTH && !text.startsWith("-") && !FORBIDDEN.test(text);

const quoted = (item: string) => `"${item.slice(0, TAG_MAX_LENGTH)}"`;

export function readTags(input: readonly string[]): string[] {
  const tags = new Map<string, string>();
  for (const item of input) {
    const tag = item.trim();
    if (tag === "") continue;
    if (!maySpell(tag)) throw new TagError(`${quoted(tag)} is not a tag. ${TAG_RULE}`);
    if (!tags.has(foldTag(tag))) tags.set(foldTag(tag), tag);
  }
  if (tags.size > TAGS_PER_KEY) throw new TagError(`A key has at most ${TAGS_PER_KEY} tags.`);
  return [...tags.values()];
}

export const splitTags = (text: string): string[] => text.split(",");

function readPatterns(items: readonly string[]): TagPatterns {
  const patterns: TagPatterns = { names: [], starts: [] };
  for (const item of items) {
    const open = item.endsWith("*");
    const name = open ? item.slice(0, -1) : item;
    if (!maySpell(name) || (!open && name === "")) {
      throw new TagError(
        `${quoted(item)} is not a tag. ${TAG_RULE} An asterisk at the end stands for every tag that starts that way.`,
      );
    }
    (open ? patterns.starts : patterns.names).push(name);
  }
  return patterns;
}

export function readTagFilter(text: string): TagFilter | null {
  const items = splitTags(text)
    .map((item) => item.trim())
    .filter((item) => item !== "");
  if (items.length === 0) return null;
  if (items.length > TAGS_PER_FILTER) {
    throw new TagError(`A tag filter has at most ${TAGS_PER_FILTER} tags.`);
  }
  return {
    any: readPatterns(items.filter((item) => !item.startsWith("-"))),
    none: readPatterns(
      items.filter((item) => item.startsWith("-")).map((item) => item.slice(1).trim()),
    ),
  };
}

export const isEmptyPattern = ({ names, starts }: TagPatterns): boolean =>
  names.length === 0 && starts.length === 0;

function matches(tags: readonly string[], { names, starts }: TagPatterns): boolean {
  const wanted = new Set(names.map(foldTag));
  const beginnings = starts.map(foldTag);
  return tags
    .map(foldTag)
    .some((tag) => wanted.has(tag) || beginnings.some((start) => tag.startsWith(start)));
}

export function matchesTags(tags: readonly string[], filter: TagFilter): boolean {
  return (isEmptyPattern(filter.any) || matches(tags, filter.any)) && !matches(tags, filter.none);
}
