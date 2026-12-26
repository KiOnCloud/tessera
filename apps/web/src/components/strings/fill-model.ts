import type { Tile } from "~/server/repo/strings";

export const FILL_WIDTH = 3;

export type TileAt = { keyId: string; lang: string };
export type DraftJob = TileAt & { previous: Tile | null };
export type TileFill = { state: "drafting" } | { state: "failed"; reason: string };
export type FillMarks = Readonly<Record<string, Readonly<Record<string, TileFill>>>>;
export type FillProgress = { done: number; total: number };
export type FillSummary = { saved: number; notSaved: number };

export function withMark(marks: FillMarks, at: TileAt, mark: TileFill | null): FillMarks {
  const { [at.lang]: _dropped, ...others } = marks[at.keyId] ?? {};
  const row = mark === null ? others : { ...others, [at.lang]: mark };
  if (Object.keys(row).length > 0) return { ...marks, [at.keyId]: row };
  const { [at.keyId]: _emptied, ...rest } = marks;
  return rest;
}

export async function runPool<Item>(
  items: readonly Item[],
  width: number,
  work: (item: Item) => Promise<boolean>,
  stopRequested: () => boolean = () => false,
): Promise<number> {
  let next = 0;
  let halted = false;
  let finished = 0;
  const worker = async () => {
    while (!halted && !stopRequested() && next < items.length) {
      const item = items[next] as Item;
      next += 1;
      const carryOn = await work(item).catch(() => false);
      finished += 1;
      if (!carryOn) halted = true;
    }
  };
  await Promise.all(Array.from({ length: Math.min(width, items.length) }, worker));
  return finished;
}
