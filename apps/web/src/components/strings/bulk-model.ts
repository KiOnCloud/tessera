import type { BulkResult, KeyAction, SkipReason, TileAction } from "~/server/repo/operations";
import type { Cursor } from "~/server/repo/string-filter";

export type BulkAction = TileAction | KeyAction;
export type BoardSelection = { kind: "keys"; ids: ReadonlySet<string> } | { kind: "all" };
export type BulkOutcome = Omit<BulkResult, "nextCursor"> & { stopped: string | null };

export const NOTHING_SELECTED: BoardSelection = { kind: "keys", ids: new Set() };
export const PICKED_KEYS_LIMIT = 500;

export const isEmptySelection = (selection: BoardSelection) =>
  selection.kind === "keys" && selection.ids.size === 0;

export const isSelected = (selection: BoardSelection, keyId: string) =>
  selection.kind === "all" || selection.ids.has(keyId);

export function toggleSelected(
  selection: BoardSelection,
  keyId: string,
  listed: readonly string[],
): BoardSelection {
  const ids = new Set(
    selection.kind === "all" ? listed.slice(0, PICKED_KEYS_LIMIT + 1) : selection.ids,
  );
  if (!ids.delete(keyId) && ids.size < PICKED_KEYS_LIMIT) ids.add(keyId);
  return { kind: "keys", ids };
}

const counted = (count: number, one: string, many: string) =>
  `${count} ${count === 1 ? one : many}`;
const translations = (count: number) => counted(count, "translation", "translations");
const keys = (count: number) => counted(count, "key", "keys");

export const selectionTitle = (selection: BoardSelection) =>
  selection.kind === "all" ? "Every matching key selected" : `${keys(selection.ids.size)} selected`;

type Wording = {
  button: string;
  title: string;
  confirm: string;
  willDo: (count: number) => string;
  did: (count: number) => string;
  explains: string;
};

export const BULK_WORDING: Record<BulkAction | "draft", Wording> = {
  approve: {
    button: "Approve…",
    title: "Approve translations",
    confirm: "Approve",
    willDo: (count) => `${translations(count)} will be approved.`,
    did: (count) => `${translations(count)} approved.`,
    explains: "A translation with an error, such as a lost placeholder, stays in review.",
  },
  unapprove: {
    button: "Back to review…",
    title: "Send translations back to review",
    confirm: "Send to review",
    willDo: (count) => `${translations(count)} will go back to To review.`,
    did: (count) => `${translations(count)} sent back to review.`,
    explains: "Exports leave out a translation that is not approved.",
  },
  "copy-source": {
    button: "Copy source…",
    title: "Copy the source text",
    confirm: "Copy source",
    willDo: (count) =>
      `${counted(count, "missing tile", "missing tiles")} will get the source text.`,
    did: (count) => `Source text copied into ${counted(count, "tile", "tiles")}.`,
    explains: "Only tiles without a translation change. Each one waits for review.",
  },
  memory: {
    button: "Fill from memory…",
    title: "Fill from translation memory",
    confirm: "Fill",
    willDo: (count) =>
      `${counted(count, "missing tile", "missing tiles")} will get a translation approved before.`,
    did: (count) => `${counted(count, "tile", "tiles")} filled from memory.`,
    explains: "Only the very same source text counts. Each filled tile waits for review.",
  },
  fix: {
    button: "Fix…",
    title: "Fix what checks found",
    confirm: "Fix",
    willDo: (count) => `${counted(count, "translation", "translations")} will be corrected.`,
    did: (count) => `${counted(count, "translation", "translations")} corrected.`,
    explains:
      "Only findings with one right answer are corrected, such as doubled spaces. A corrected translation waits for review again.",
  },
  clear: {
    button: "Clear…",
    title: "Clear translations",
    confirm: "Clear",
    willDo: (count) => `${translations(count)} will be removed.`,
    did: (count) => `${translations(count)} cleared.`,
    explains: "The tiles become Missing. The keys and their source text stay.",
  },
  tag: {
    button: "Add tags…",
    title: "Add tags",
    confirm: "Add tags",
    willDo: (count) => `${keys(count)} will get the tags.`,
    did: (count) => `${keys(count)} tagged.`,
    explains: "Separate tags with a comma, such as ios, release-2.",
  },
  untag: {
    button: "Remove tags…",
    title: "Remove tags",
    confirm: "Remove tags",
    willDo: (count) => `${keys(count)} will lose the tags.`,
    did: (count) => `Tags removed from ${keys(count)}.`,
    explains: "Separate tags with a comma, such as ios, release-2.",
  },
  move: {
    button: "Move…",
    title: "Move to another namespace",
    confirm: "Move",
    willDo: (count) => `${keys(count)} will move.`,
    did: (count) => `${keys(count)} moved to another namespace.`,
    explains:
      "A namespace is one file of the project. A name that is not in use yet starts a new one.",
  },
  delete: {
    button: "Delete keys…",
    title: "Delete keys",
    confirm: "Delete keys",
    willDo: (count) =>
      `${keys(count)} and their translations will leave the board and every export.`,
    did: (count) => `${keys(count)} deleted.`,
    explains: "You can bring deleted keys back in Activity.",
  },
  draft: {
    button: "Draft with AI",
    title: "Draft with AI",
    confirm: "Draft",
    willDo: (count) => `${translations(count)} will be drafted with AI.`,
    did: (count) => `${translations(count)} drafted with AI.`,
    explains: "Each draft waits for review.",
  },
};

const SKIPPED: Record<SkipReason, (count: number) => string> = {
  "no-translation": (count) => `${counted(count, "tile has", "tiles have")} no translation yet.`,
  "has-translation": (count) =>
    `${counted(count, "tile already has", "tiles already have")} a translation.`,
  "not-in-memory": (count) =>
    `${counted(count, "missing tile has", "missing tiles have")} no approved translation of the same text.`,
  "differs-in-memory": (count) =>
    `${counted(count, "missing tile has", "missing tiles have")} several approved translations that differ.`,
  "nothing-to-fix": (count) =>
    `${counted(count, "translation has", "translations have")} nothing that can be corrected without a person.`,
  "failed-check": (count) =>
    `${counted(count, "translation has", "translations have")} an error and ${count === 1 ? "is" : "are"} left out.`,
  "too-many-tags": (count) => `${counted(count, "key has", "keys have")} no room for more tags.`,
  "already-there": (count) => `${counted(count, "key is", "keys are")} in that namespace already.`,
  "name-taken": (count) =>
    `${counted(count, "key has", "keys have")} a name that is taken there, maybe by a deleted key.`,
  "changed-meanwhile": (count) =>
    `${counted(count, "translation was", "translations were")} changed by somebody else meanwhile.`,
};

export const skippedLines = (skipped: BulkResult["skipped"]): string[] =>
  (Object.keys(SKIPPED) as SkipReason[]).flatMap((reason) => {
    const count = skipped[reason] ?? 0;
    return count === 0 ? [] : [SKIPPED[reason](count)];
  });

const isBulkAction = (action: string): action is keyof typeof BULK_WORDING =>
  Object.hasOwn(BULK_WORDING, action);

export const describeOperation = (action: string, items: number): string =>
  isBulkAction(action) ? BULK_WORDING[action].did(items) : `${items} changed.`;

export function describeUndo({ restored, kept }: { restored: number; kept: number }): string {
  const back = `Undone: ${counted(restored, "change", "changes")} taken back.`;
  if (kept === 0) return back;
  return `${back} ${counted(kept, "item was", "items were")} changed since and ${kept === 1 ? "stays" : "stay"} as ${kept === 1 ? "it is" : "they are"}.`;
}

export async function runThroughPages(
  request: (cursor: Cursor | null) => Promise<BulkResult>,
  onProgress: (changed: number) => void = () => undefined,
): Promise<BulkOutcome> {
  const outcome: BulkOutcome = { changed: 0, skipped: {}, stopped: null };
  let cursor: Cursor | null = null;
  do {
    try {
      const result: BulkResult = await request(cursor);
      outcome.changed += result.changed;
      for (const [reason, count] of Object.entries(result.skipped) as [SkipReason, number][]) {
        outcome.skipped[reason] = (outcome.skipped[reason] ?? 0) + count;
      }
      onProgress(outcome.changed);
      cursor = result.nextCursor;
    } catch (error) {
      outcome.stopped = error instanceof Error ? error.message : "The server did not answer.";
      return outcome;
    }
  } while (cursor !== null);
  return outcome;
}
