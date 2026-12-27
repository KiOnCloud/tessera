import { and, eq, sql } from "drizzle-orm";
import { aiUsage } from "../db/schema";
import type { Db } from "../platform";

export type UsageCount = { tiles: number; inputTokens: number; outputTokens: number };

const ofMonth = (workspaceId: string, month: string) =>
  and(eq(aiUsage.workspaceId, workspaceId), eq(aiUsage.month, month));

export async function readUsage(db: Db, workspaceId: string, month: string): Promise<UsageCount> {
  const [row] = await db
    .select({
      tiles: aiUsage.cells,
      inputTokens: aiUsage.inputTokens,
      outputTokens: aiUsage.outputTokens,
    })
    .from(aiUsage)
    .where(ofMonth(workspaceId, month));
  return row ?? { tiles: 0, inputTokens: 0, outputTokens: 0 };
}

export async function reserveTile(
  db: Db,
  workspaceId: string,
  month: string,
  limit: number | null,
): Promise<boolean> {
  if (limit !== null && limit <= 0) return false;
  const reserved = await db
    .insert(aiUsage)
    .values({ workspaceId, month, cells: 1 })
    .onConflictDoUpdate({
      target: [aiUsage.workspaceId, aiUsage.month],
      set: { cells: sql`${aiUsage.cells} + 1` },
      setWhere: limit === null ? undefined : sql`${aiUsage.cells} < ${limit}`,
    })
    .returning({ tiles: aiUsage.cells });
  return reserved.length > 0;
}

export async function releaseTile(db: Db, workspaceId: string, month: string): Promise<void> {
  await db
    .update(aiUsage)
    .set({ cells: sql`max(${aiUsage.cells} - 1, 0)` })
    .where(ofMonth(workspaceId, month));
}

export async function recordTokens(
  db: Db,
  workspaceId: string,
  month: string,
  spent: { inputTokens: number; outputTokens: number },
): Promise<void> {
  if (spent.inputTokens === 0 && spent.outputTokens === 0) return;
  await db
    .update(aiUsage)
    .set({
      inputTokens: sql`${aiUsage.inputTokens} + ${spent.inputTokens}`,
      outputTokens: sql`${aiUsage.outputTokens} + ${spent.outputTokens}`,
    })
    .where(ofMonth(workspaceId, month));
}
