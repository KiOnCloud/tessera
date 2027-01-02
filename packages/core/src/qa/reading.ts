import { type Edit, type Finding, shortenDetail } from "./finding";
import { findTerm, type GlossaryTerm } from "./glossary";
import { baseLanguage, writesWithoutSpaces } from "./language-rules";
import type { PlaceholderSyntax } from "./placeholders";
import { editInMessage, pairBranches, readMessage, type VisibleText } from "./visible-text";

export const MISTAKE_KINDS = ["spelling", "grammar"] as const;
export type MistakeKind = (typeof MISTAKE_KINDS)[number];

export type Mistake = {
  kind: MistakeKind;
  wrong: string;
  right: string;
  why: string;
  start: number;
  end: number;
  certain: boolean;
};

export type Reading = { text: string; mistakes: readonly Mistake[] };

export type Passage = { text: string; when: string | null; visible: VisibleText };

export type Claim = { wrong: string; right: string; kind: string; why: string };

const hasWords =
  /\p{L}{2}|[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u;
const mostPassages = 24;

function describeCase({ branch }: VisibleText): string | null {
  if (branch === null) return null;
  const { argument, isPlural, name, numbers } = branch;
  if (!isPlural) return `${argument} is "${name}"`;
  const number = numbers.find((value) => value > 2) ?? numbers.at(-1);
  return number === undefined
    ? `${argument} is a number of the form "${name}"`
    : `${argument} is the number ${number}, which stands where # is`;
}

export function passagesOf(text: string, lang: string, syntax: PlaceholderSyntax): Passage[] {
  const message = readMessage(text, lang, syntax);
  if (message === null) return [];
  const seen = new Set<string>();
  return pairBranches(message, message, [])
    .flatMap(({ target }): Passage[] => {
      const when = describeCase(target);
      const id = `${when}\n${target.text}`;
      if (seen.has(id) || !hasWords.test(target.plain)) return [];
      seen.add(id);
      return [{ text: target.text, when, visible: target }];
    })
    .slice(0, mostPassages);
}

type Range = { start: number; end: number };

const wordCharacter = /[\p{L}\p{M}\p{N}]/u;
const codeCharacter = /[{}<>%#\\$@\uE0F0-\uE0F2]/u;

function placesOf({ text, plain }: VisibleText, wrong: string, lang: string): Range[] {
  const places: Range[] = [];
  const spaced = !writesWithoutSpaces(lang);
  const joins = (inside: string | undefined, outside: string | undefined) =>
    spaced && wordCharacter.test(inside ?? "") && wordCharacter.test(outside ?? "");
  for (let start = text.indexOf(wrong); start >= 0; start = text.indexOf(wrong, start + 1)) {
    const end = start + wrong.length;
    if (joins(wrong[0], plain[start - 1]) || joins(wrong.at(-1), plain[end])) continue;
    places.push({ start, end });
  }
  return places;
}

type Word = Range & { text: string };

function wordsIn(text: string, lang: string): Word[] {
  if (!writesWithoutSpaces(lang)) {
    return [...text.matchAll(/\S+/gu)].map(({ 0: word, index }) => ({
      text: word,
      start: index,
      end: index + word.length,
    }));
  }
  return [...new Intl.Segmenter(lang, { granularity: "word" }).segment(text)].map(
    ({ segment, index }) => ({ text: segment, start: index, end: index + segment.length }),
  );
}

type Change = Range & { wrong: string; right: string };

function differingWords(wrong: string, right: string, lang: string): Change | null {
  const before = wordsIn(wrong, lang);
  const after = wordsIn(right, lang);
  const least = Math.min(before.length, after.length) - 1;
  if (least < 0) return null;
  let last = 0;
  while (last < least && before.at(-1 - last)?.text === after.at(-1 - last)?.text) last++;
  let first = 0;
  while (first < least - last && before[first]?.text === after[first]?.text) first++;
  const from = before[first];
  const to = before[before.length - 1 - last];
  const start = after[first];
  const end = after[after.length - 1 - last];
  if (from === undefined || to === undefined || start === undefined || end === undefined) {
    return null;
  }
  return {
    start: from.start,
    end: to.end,
    wrong: wrong.slice(from.start, to.end),
    right: right.slice(start.start, end.end),
  };
}

const edgeMarks = /^[^\p{L}\p{M}\p{N}]+|[^\p{L}\p{M}\p{N}]+$/gu;
const bare = (text: string) =>
  text
    .normalize("NFC")
    .replace(/[’ʼ`´]/g, "'")
    .replace(edgeMarks, "")
    .toLowerCase();

const toneMarks = /[\u0300\u0301\u0303\u0309\u0323]/g;
const withToneAtTheEnd = (text: string) =>
  text
    .normalize("NFD")
    .replace(
      /[\p{L}\p{M}]+/gu,
      (word) => word.replace(toneMarks, "") + (word.match(toneMarks) ?? []).join(""),
    );

const isSameWriting = (wrong: string, right: string, lang: string) =>
  wrong === right ||
  wrong.replaceAll("-", "") === right.replaceAll("-", "") ||
  (baseLanguage(lang) === "vi" && withToneAtTheEnd(wrong) === withToneAtTheEnd(right));

export function lettersApart(a: string, b: string): number {
  let row = Array.from({ length: b.length + 1 }, (_, index) => index);
  for (const [line, letter] of [...a].entries()) {
    const next = [line + 1];
    for (const [index, other] of [...b].entries()) {
      const replaced = (row[index] ?? 0) + (letter === other ? 0 : 1);
      next.push(Math.min((row[index + 1] ?? 0) + 1, (next[index] ?? 0) + 1, replaced));
    }
    row = next;
  }
  return row.at(-1) ?? 0;
}

const longestMistake = 120;
const mostGrammarWords = 6;

function isSmallEnough(kind: MistakeKind, wrong: string, right: string, lang: string): boolean {
  const longest = Math.max(wrong.length, right.length);
  if (longest > longestMistake) return false;
  if (kind === "spelling") {
    return lettersApart(wrong, right) <= Math.max(2, Math.ceil(longest * 0.4));
  }
  return writesWithoutSpaces(lang)
    ? lettersApart(wrong, right) <= Math.max(4, Math.ceil(longest * 0.5))
    : Math.max(wrong.split(/\s+/).length, right.split(/\s+/).length) <= mostGrammarWords;
}

const nameLike = /\p{Ll}\p{Lu}|^(?=.*\p{Lu})[\p{Lu}\p{N}]{2,5}$/u;
const lettersAndNumbers = /[\p{L}\p{M}\p{N}]+/gu;

function changesName(wrong: string, right: string, source: string): boolean {
  const kept = new Set(right.match(lettersAndNumbers));
  const known = new Set(source.match(lettersAndNumbers));
  return (wrong.match(lettersAndNumbers) ?? []).some(
    (word) => !kept.has(word) && ((word.length > 2 && known.has(word)) || nameLike.test(word)),
  );
}

export type ReadingContext = {
  lang: string;
  source: string;
  glossary: readonly GlossaryTerm[];
};

const ownTerms = ({ glossary, lang }: Pick<ReadingContext, "glossary" | "lang">): string[] =>
  glossary.flatMap(({ kind, term, translations }) => {
    const own = kind === "keep" ? term : (translations[lang] ?? "");
    return own.trim() === "" ? [] : [own.trim()];
  });

export const termsToKeep = (
  texts: readonly string[],
  context: Pick<ReadingContext, "glossary" | "lang">,
): string[] => ownTerms(context).filter((own) => texts.some((text) => hasTerm(text, own)));

const hasTerm = (text: string, own: string) => findTerm(text, own, false).length > 0;

const tidy = (why: string) =>
  why
    .replace(/\s+/g, " ")
    .trim()
    .replace(/[.。]+$/, "")
    .slice(0, 200);

const isMistakeKind = (kind: string): kind is MistakeKind =>
  MISTAKE_KINDS.some((known) => known === kind);

function believe(claim: Claim, { visible }: Passage, context: ReadingContext): Mistake[] {
  const { kind } = claim;
  const { lang } = context;
  if (!isMistakeKind(kind)) return [];
  const wrong = claim.wrong.trim();
  const places = wrong === "" ? [] : placesOf(visible, wrong, lang);
  if (places.length === 0 || (places.length > 1 && kind === "grammar")) return [];
  const change = differingWords(wrong, claim.right.trim(), lang);
  if (change === null) return [];
  const [before, after] = [bare(change.wrong), bare(change.right)];
  if (before === "" || after === "" || isSameWriting(before, after, lang)) return [];
  if (!isSmallEnough(kind, before, after, lang)) return [];
  if (changesName(change.wrong, change.right, context.source)) return [];
  if (codeCharacter.test(change.right)) return [];
  if (ownTerms(context).some((own) => hasTerm(change.wrong, own))) return [];

  return places.flatMap((place): Mistake[] => {
    const start = place.start + change.start;
    const end = place.start + change.end;
    if (codeCharacter.test(visible.plain.slice(start, end))) return [];
    const edit = editInMessage(visible, { start, end, text: change.right });
    return edit === null
      ? []
      : [
          {
            kind,
            wrong: change.wrong,
            right: change.right,
            why: tidy(claim.why),
            start: edit.start,
            end: edit.end,
            certain: true,
          },
        ];
  });
}

const overlaps = (a: Range, b: Range) => a.start < b.end && b.start < a.end;

const shows = ({ visible }: Passage, { start, end }: Range) =>
  visible.pieces.some((piece) => piece.start <= start && end <= piece.start + piece.length);

export function mistakesIn(
  read: readonly { passage: Passage; claims: readonly Claim[] }[],
  context: ReadingContext,
): Mistake[] {
  const found = read.map(({ passage, claims }) => ({
    passage,
    mistakes: claims.flatMap((claim) => believe(claim, passage, context)),
  }));
  const kept: Mistake[] = [];
  for (const mistake of found.flatMap(({ mistakes }) => mistakes)) {
    if (kept.some((earlier) => overlaps(earlier, mistake))) continue;
    const isSeenEverywhere = found
      .filter(({ passage }) => shows(passage, mistake))
      .every(({ mistakes }) =>
        mistakes.some(({ start, right }) => start === mistake.start && right === mistake.right),
      );
    kept.push({ ...mistake, certain: mistake.kind === "spelling" || isSeenEverywhere });
  }
  return kept.sort((a, b) => a.start - b.start);
}

function sharedStart(a: string, b: string): number {
  let length = 0;
  while (length < a.length && length < b.length && a[length] === b[length]) length++;
  return length;
}

function sharedEnd(a: string, b: string, most: number): number {
  let length = 0;
  while (length < most && a[a.length - 1 - length] === b[b.length - 1 - length]) length++;
  return length;
}

export function mistakesStillIn({ text, mistakes }: Reading, now: string): Mistake[] {
  if (text === now) return [...mistakes];
  const start = sharedStart(text, now);
  const end = sharedEnd(text, now, Math.min(text.length, now.length) - start);
  const moved = now.length - text.length;
  return mistakes.flatMap((mistake) => {
    const place =
      mistake.end <= start
        ? mistake
        : mistake.start >= text.length - end
          ? { ...mistake, start: mistake.start + moved, end: mistake.end + moved }
          : null;
    if (place === null || now.slice(place.start, place.end) !== mistake.wrong) return [];
    const isCut =
      wordCharacter.test(now[place.start - 1] ?? "") !==
        wordCharacter.test(text[mistake.start - 1] ?? "") ||
      wordCharacter.test(now[place.end] ?? "") !== wordCharacter.test(text[mistake.end] ?? "");
    return isCut ? [] : [place];
  });
}

export function checkReading(reading: Reading, target: string): Finding[] {
  const byDetail = new Map<string, Mistake[]>();
  for (const mistake of mistakesStillIn(reading, target)) {
    const detail = shortenDetail(`${mistake.kind}: ${mistake.wrong} → ${mistake.right}`);
    byDetail.set(detail, [...(byDetail.get(detail) ?? []), mistake]);
  }
  return [...byDetail].flatMap(([detail, same]): Finding[] => {
    const [first] = same;
    if (first === undefined) return [];
    const { kind, wrong, right, why } = first;
    const edits = same.map(({ start, end }): Edit => ({ start, end, text: right }));
    return [
      {
        check: kind,
        detail,
        problem: `"${wrong}" should be "${right}"${why === "" ? "" : `: ${why}`}`,
        ...(same.every(({ certain }) => certain) ? { edits } : {}),
      },
    ];
  });
}
