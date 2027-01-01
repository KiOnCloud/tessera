import type { CheckId } from "./check-catalog";

export type Edit = { start: number; end: number; text: string };

export type Finding = {
  check: CheckId;
  detail: string;
  problem: string;
  edits?: readonly Edit[];
};

const longestDetail = 200;

export const shortenDetail = (detail: string) => detail.slice(0, longestDetail);

export function applyEdits(text: string, edits: readonly Edit[]): string | null {
  const ordered = [...edits].sort((a, b) => a.start - b.start || a.end - b.end);
  let result = "";
  let position = 0;
  let previous: Edit | undefined;
  for (const edit of ordered) {
    if (previous !== undefined && previous.start === edit.start) {
      if (previous.end === edit.end && previous.text === edit.text) continue;
      return null;
    }
    if (edit.start < position) return null;
    result += text.slice(position, edit.start) + edit.text;
    position = edit.end;
    previous = edit;
  }
  return result + text.slice(position);
}
