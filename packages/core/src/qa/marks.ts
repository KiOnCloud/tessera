import { findTerm, type GlossaryTerm } from "./glossary";
import { extractPlaceholders, type PlaceholderSyntax } from "./placeholders";

export type Mark =
  | { kind: "placeholder"; start: number; end: number }
  | { kind: "term"; start: number; end: number; term: string };

const overlaps = (a: Mark, b: Mark) => a.start < b.end && b.start < a.end;

export function findMarks(
  source: string,
  glossary: readonly GlossaryTerm[],
  syntax: PlaceholderSyntax,
): Mark[] {
  const marks: Mark[] = extractPlaceholders(source, syntax).map(({ start, end }) => ({
    kind: "placeholder",
    start,
    end,
  }));
  const terms: Mark[] = glossary
    .flatMap((entry) =>
      findTerm(source, entry.term, entry.caseSensitive).map((range) => ({
        kind: "term" as const,
        ...range,
        term: entry.term,
      })),
    )
    .sort((a, b) => b.end - b.start - (a.end - a.start) || a.start - b.start);
  for (const term of terms) {
    if (!marks.some((mark) => overlaps(mark, term))) marks.push(term);
  }
  return marks.sort((a, b) => a.start - b.start);
}
