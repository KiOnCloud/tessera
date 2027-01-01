import { KEY_ACTIONS, TILE_ACTIONS } from "@tessera/core/bulk";
import type { Translate } from "~/i18n/text";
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

export const selectionTitle = (t: Translate, selection: BoardSelection) =>
  selection.kind === "all"
    ? t("strings.allSelected")
    : t("strings.selection", { count: selection.ids.size });

const SKIP_REASONS: readonly SkipReason[] = [
  "no-translation",
  "has-translation",
  "not-in-memory",
  "differs-in-memory",
  "nothing-to-fix",
  "failed-check",
  "too-many-tags",
  "already-there",
  "name-taken",
  "changed-meanwhile",
];

export const skippedLines = (t: Translate, skipped: BulkResult["skipped"]): string[] =>
  SKIP_REASONS.flatMap((reason) => {
    const count = skipped[reason] ?? 0;
    return count === 0 ? [] : [t(`skipped.${reason}`, { count })];
  });

const OPERATIONS: readonly (BulkAction | "draft")[] = [...TILE_ACTIONS, ...KEY_ACTIONS, "draft"];

export function describeOperation(t: Translate, action: string, items: number): string {
  const known = OPERATIONS.find((operation) => operation === action);
  return t(`bulk.${known ?? "unknown"}.did`, { count: items });
}

export function describeUndo(
  t: Translate,
  { restored, kept }: { restored: number; kept: number },
): string {
  const back = t("undo.taken", { count: restored });
  return kept === 0 ? back : `${back} ${t("undo.kept", { count: kept })}`;
}

export async function runThroughPages(
  t: Translate,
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
      outcome.stopped = error instanceof Error ? error.message : t("bulk.noAnswer");
      return outcome;
    }
  } while (cursor !== null);
  return outcome;
}
