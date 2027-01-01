import { type MessageFormatElement, parse, TYPE } from "@formatjs/icu-messageformat-parser";

const SLOT = "\ufffc";
const PLACEHOLDER =
  /\{\{[^{}\n]{0,80}\}\}|[$%#]?\{[^{}\n]{0,80}\}|%(?:\d{1,3}\$)?[-+#0]{0,5}\d{0,4}(?:\.\d{1,4})?l{0,2}[@sdiuxofegc]|<[a-z0-9][^<>\n]{0,200}\/>/gi;
const WORD = /[\p{L}\p{N}]/u;
const EDGE_MARKS = /^[\s¿¡]+|[\s.,:;!?…。、！？；：]+$/gu;
const WIDE = /[\u1100-\u11ff\u2e80-\u9fff\uac00-\ud7ff\uf900-\ufaff]/;

const COMPARED_CHARACTERS = 5000;
const MAX_PROBES = 10;
const LEAST_SHARED_PROBES = 0.3;

const SAME_BUT_CASE_OR_SPACES = 0.99;
const SAME_BUT_EDGE_MARKS = 0.98;
const SAME_BUT_PLACEHOLDER_NAMES = 0.97;
const MOST_FOR_DIFFERENT_WORDS = 0.96;

export const LEAST_SIMILARITY = 0.5;

function wordsOf(elements: readonly MessageFormatElement[]): string {
  return elements
    .map((element) => {
      if (element.type === TYPE.literal) return element.value;
      if (element.type === TYPE.plural || element.type === TYPE.select) {
        return Object.values(element.options)
          .map((option) => wordsOf(option.value))
          .join(" ");
      }
      if (element.type === TYPE.tag) return wordsOf(element.children);
      return SLOT;
    })
    .join("");
}

function withoutBranchSyntax(text: string): string {
  if (!/,\s*(?:plural|select|selectordinal)\s*,/.test(text)) return text;
  try {
    return wordsOf(parse(text, { ignoreTag: true }));
  } catch {
    return text;
  }
}

const plain = (text: string) =>
  text
    .normalize("NFKC")
    .toLowerCase()
    .replace(/\p{Cf}+/gu, "")
    .replace(/\s+/g, " ")
    .trim();

const withoutEdgeMarks = (text: string) => text.replace(EDGE_MARKS, "") || text;

type Folded = { plain: string; bare: string; shape: string };

function fold(text: string): Folded {
  const typed = plain(text);
  const words = withoutEdgeMarks(plain(withoutBranchSyntax(text).replace(PLACEHOLDER, SLOT)));
  return { plain: typed, bare: withoutEdgeMarks(typed), shape: words };
}

const pieceLength = (pair: string) => (WIDE.test(pair) ? 2 : 3);

function piecesOf(text: string): string[] {
  const characters = [...text];
  return characters.flatMap((_character, at) => {
    const length = pieceLength(characters.slice(at, at + 2).join(""));
    return at + length > characters.length ? [] : [characters.slice(at, at + length).join("")];
  });
}

function countPieces(shape: string): { total: number; times: Map<string, number> } {
  const pieces = piecesOf(` ${shape.slice(0, COMPARED_CHARACTERS)} `);
  const times = new Map<string, number>();
  for (const piece of pieces) times.set(piece, (times.get(piece) ?? 0) + 1);
  return { total: pieces.length, times };
}

export function similarityTo(text: string): (other: string) => number {
  const own = fold(text);
  const ownPieces = countPieces(own.shape);
  return (other) => {
    if (other === text) return 1;
    const its = fold(other);
    if (its.plain === own.plain) return own.plain === "" ? 0 : SAME_BUT_CASE_OR_SPACES;
    if (!WORD.test(own.shape) || !WORD.test(its.shape)) return 0;
    if (its.bare === own.bare) return SAME_BUT_EDGE_MARKS;
    if (its.shape === own.shape) return SAME_BUT_PLACEHOLDER_NAMES;
    const itsPieces = countPieces(its.shape);
    let shared = 0;
    for (const [piece, times] of itsPieces.times) {
      shared += Math.min(times, ownPieces.times.get(piece) ?? 0);
    }
    return Math.min(MOST_FOR_DIFFERENT_WORDS, (2 * shared) / (ownPieces.total + itsPieces.total));
  };
}

export type Probes = { pieces: string[]; leastShared: number; shortest: number; longest: number };

const lowerAscii = (text: string) => text.replace(/[A-Z]+/g, (found) => found.toLowerCase());

export function probesFor(text: string): Probes | null {
  const words = withoutBranchSyntax(text).replace(PLACEHOLDER, SLOT).normalize("NFC");
  const runs = lowerAscii(words)
    .split(/[\ufffc\p{Cf}]+|[^\S ]+| {2,}/u)
    .map((run) => withoutEdgeMarks(run.trim()))
    .filter((run) => WORD.test(run));
  const found = [
    ...new Set(
      runs.flatMap((run) => {
        const pieces = piecesOf(run.slice(0, COMPARED_CHARACTERS));
        return pieces.length === 0 ? [run] : pieces;
      }),
    ),
  ];
  if (found.length === 0) return null;
  const pieces =
    found.length <= MAX_PROBES
      ? found
      : Array.from(
          { length: MAX_PROBES },
          (_unused, index) => found[Math.floor(((index + 0.5) * found.length) / MAX_PROBES)] ?? "",
        );
  const compared = [...fold(text).shape].length;
  return {
    pieces,
    leastShared: Math.max(1, Math.floor(pieces.length * LEAST_SHARED_PROBES)),
    shortest: Math.floor(compared / 3),
    longest: 3 * Math.max([...text].length, compared) + 20,
  };
}
