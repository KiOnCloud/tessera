export const MAX_BOUND_PARAMETERS = 100;

function sliceEvery<Item>(items: readonly Item[], size: number): Item[][] {
  const chunks: Item[][] = [];
  for (let start = 0; start < items.length; start += size) {
    chunks.push(items.slice(start, start + size));
  }
  return chunks;
}

export function chunkRows<Row>(rows: readonly Row[], columnsPerRow: number): Row[][] {
  if (!Number.isInteger(columnsPerRow) || columnsPerRow < 1) {
    throw new Error("columnsPerRow must be a positive whole number");
  }
  if (columnsPerRow > MAX_BOUND_PARAMETERS) {
    throw new Error(
      `a row with ${columnsPerRow} columns does not fit in one statement of ${MAX_BOUND_PARAMETERS} parameters`,
    );
  }
  return sliceEvery(rows, Math.floor(MAX_BOUND_PARAMETERS / columnsPerRow));
}

export function chunkValues<Value>(values: readonly Value[], otherParameters = 0): Value[][] {
  const room = MAX_BOUND_PARAMETERS - otherParameters;
  if (!Number.isInteger(room) || room < 1) {
    throw new Error(
      `${otherParameters} other parameters leave no room for a value in one statement of ${MAX_BOUND_PARAMETERS} parameters`,
    );
  }
  return sliceEvery(values, room);
}
