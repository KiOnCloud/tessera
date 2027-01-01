import { and, eq, sql } from "drizzle-orm";
import type { AiVendor } from "../ai-vendors";
import { runBatch } from "../db/batch";
import { aiModelUsage, aiUsage, workspace } from "../db/schema";
import type { Db } from "../platform";

export type UsageCount = { tiles: number; inputTokens: number; outputTokens: number };
export type ModelTokens = {
  vendor: AiVendor;
  model: string;
  inputTokens: number;
  outputTokens: number;
};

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

const total = (spent: readonly ModelTokens[], count: "inputTokens" | "outputTokens") =>
  spent.reduce((sum, tokens) => sum + tokens[count], 0);

export async function recordTokens(
  db: Db,
  workspaceId: string,
  month: string,
  spent: readonly ModelTokens[],
): Promise<void> {
  const counted = spent.filter(({ inputTokens, outputTokens }) => inputTokens + outputTokens > 0);
  if (counted.length === 0) return;
  await runBatch(db, [
    db
      .update(aiUsage)
      .set({
        inputTokens: sql`${aiUsage.inputTokens} + ${total(counted, "inputTokens")}`,
        outputTokens: sql`${aiUsage.outputTokens} + ${total(counted, "outputTokens")}`,
      })
      .where(ofMonth(workspaceId, month)),
    ...counted.map((tokens) =>
      db
        .insert(aiModelUsage)
        .values({ workspaceId, month, ...tokens })
        .onConflictDoUpdate({
          target: [
            aiModelUsage.workspaceId,
            aiModelUsage.month,
            aiModelUsage.vendor,
            aiModelUsage.model,
          ],
          set: {
            inputTokens: sql`${aiModelUsage.inputTokens} + excluded.input_tokens`,
            outputTokens: sql`${aiModelUsage.outputTokens} + excluded.output_tokens`,
          },
        }),
    ),
  ]);
}

export async function readModelUsage(
  db: Db,
  workspaceId: string,
  month: string,
): Promise<ModelTokens[]> {
  return db
    .select({
      vendor: aiModelUsage.vendor,
      model: aiModelUsage.model,
      inputTokens: aiModelUsage.inputTokens,
      outputTokens: aiModelUsage.outputTokens,
    })
    .from(aiModelUsage)
    .where(and(eq(aiModelUsage.workspaceId, workspaceId), eq(aiModelUsage.month, month)))
    .orderBy(aiModelUsage.vendor, aiModelUsage.model);
}

export async function mayAskOtherVendors(db: Db, workspaceId: string): Promise<boolean> {
  const [row] = await db
    .select({ allowed: workspace.aiVendorsAllowed })
    .from(workspace)
    .where(eq(workspace.id, workspaceId));
  return row?.allowed ?? false;
}

export async function saveOtherVendorsAllowed(
  db: Db,
  workspaceId: string,
  aiVendorsAllowed: boolean,
): Promise<void> {
  await db.update(workspace).set({ aiVendorsAllowed }).where(eq(workspace.id, workspaceId));
}
