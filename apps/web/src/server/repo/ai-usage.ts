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

export async function reserveTiles(
  db: Db,
  workspaceId: string,
  month: string,
  { tiles, limit }: { tiles: number; limit: number | null },
): Promise<boolean> {
  if (limit !== null && tiles > limit) return false;
  const reserved = await db
    .insert(aiUsage)
    .values({ workspaceId, month, cells: tiles })
    .onConflictDoUpdate({
      target: [aiUsage.workspaceId, aiUsage.month],
      set: { cells: sql`${aiUsage.cells} + ${tiles}` },
      setWhere: limit === null ? undefined : sql`${aiUsage.cells} + ${tiles} <= ${limit}`,
    })
    .returning({ tiles: aiUsage.cells });
  return reserved.length > 0;
}

export async function releaseTiles(
  db: Db,
  workspaceId: string,
  month: string,
  tiles: number,
): Promise<void> {
  await db
    .update(aiUsage)
    .set({ cells: sql`max(${aiUsage.cells} - ${tiles}, 0)` })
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
