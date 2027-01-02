const graphemes = new Intl.Segmenter(undefined, { granularity: "grapheme" });

export function countCharacters(text: string): number {
  let count = 0;
  for (const _ of graphemes.segment(text)) count++;
  return count;
}

export function checkLength(target: string, maxLength: number): { ok: boolean; message: string } {
  const length = countCharacters(target);
  return length <= maxLength
    ? { ok: true, message: `${length} of ${maxLength} characters.` }
    : { ok: false, message: `${length} characters; the limit is ${maxLength}.` };
}

const edges = (text: string) => ({
  lead: text.slice(0, text.length - text.trimStart().length),
  tail: text.slice(text.trimEnd().length),
});

export function checkEdgeSpaces(source: string, target: string): { ok: boolean; message: string } {
  const wanted = edges(source);
  const given = edges(target);
  return wanted.lead === given.lead && wanted.tail === given.tail
    ? { ok: true, message: "Leading and trailing spaces match the source." }
    : { ok: false, message: "Leading or trailing spaces differ from the source." };
}

export function matchEdgeSpaces(source: string, target: string): string {
  const { lead, tail } = edges(source);
  return lead + target.trim() + tail;
}
