export const MAX_BOUND_PARAMETERS = 100;

export function chunkRows<Row>(rows: readonly Row[], columnsPerRow: number): Row[][] {
  if (!Number.isInteger(columnsPerRow) || columnsPerRow < 1) {
    throw new Error("columnsPerRow must be a positive whole number");
  }
  if (columnsPerRow > MAX_BOUND_PARAMETERS) {
    throw new Error(
      `a row with ${columnsPerRow} columns does not fit in one statement of ${MAX_BOUND_PARAMETERS} parameters`,
    );
  }
  const rowsPerStatement = Math.floor(MAX_BOUND_PARAMETERS / columnsPerRow);
  const chunks: Row[][] = [];
  for (let start = 0; start < rows.length; start += rowsPerStatement) {
    chunks.push(rows.slice(start, start + rowsPerStatement));
  }
  return chunks;
}
