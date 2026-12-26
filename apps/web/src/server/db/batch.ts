import type { BatchItem } from "drizzle-orm/batch";
import type { Db } from "../platform";

export type Statement = BatchItem<"sqlite">;

export async function runBatch(db: Db, statements: readonly Statement[]): Promise<void> {
  const [first, ...rest] = statements;
  if (first === undefined) return;
  await db.batch([first, ...rest]);
}
