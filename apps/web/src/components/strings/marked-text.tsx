import type { Mark } from "@tessera/core/qa/index";

type Part = { start: number; text: string; mark: Mark | null };

function partsOf(text: string, marks: readonly Mark[]): Part[] {
  const parts: Part[] = [];
  let at = 0;
  for (const mark of marks) {
    if (mark.start > at) parts.push({ start: at, text: text.slice(at, mark.start), mark: null });
    parts.push({ start: mark.start, text: text.slice(mark.start, mark.end), mark });
    at = mark.end;
  }
  if (at < text.length) parts.push({ start: at, text: text.slice(at), mark: null });
  return parts;
}

export function MarkedText({ text, marks }: { text: string; marks: readonly Mark[] }) {
  return partsOf(text, marks).map((part) => {
    if (part.mark === null) return <span key={part.start}>{part.text}</span>;
    if (part.mark.kind === "placeholder") {
      return (
        <span key={part.start} className="mark-placeholder">
          {part.text}
        </span>
      );
    }
    return (
      <span key={part.start} className="mark-term" title={`Glossary term: ${part.mark.term}`}>
        {part.text}
      </span>
    );
  });
}
