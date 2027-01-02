import { and, eq, type SQL, sql } from "drizzle-orm";
import type { AiVendor } from "../ai-vendors";
import { plansFor } from "../billing/meter";
import { runBatch } from "../db/batch";
import { aiModelUsage, aiUsage, workspace, workspacePlan } from "../db/schema";
import type { Db } from "../platform";
import { readWorkspacePlan } from "./plan";
import { ensurePlan, isOverPlan } from "./word-count";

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

const usedTiles = (workspaceId: string, month: string) =>
  sql`coalesce((select ${aiUsage.cells} from ${aiUsage} where ${ofMonth(workspaceId, month)}), 0)`;

const beyondPlan = (tiles: SQL) =>
  sql`coalesce(max(${tiles} - ${workspacePlan.creditLimit}, 0), 0)`;

export type Allowance = { usage: UsageCount; left: number | null };

export async function readAllowance(
  db: Db,
  workspaceId: string,
  month: string,
  limit: number | null,
  now: Date,
): Promise<Allowance> {
  const usage = await readUsage(db, workspaceId, month);
  const used = usage.tiles;
  const byOperator = limit === null ? [] : [Math.max(limit - used, 0)];
  if (plansFor(db) === null) return { usage, left: byOperator[0] ?? null };
  const { creditLimit, creditsLeft } = await readWorkspacePlan(db, workspaceId, now);
  const byPlan = creditLimit === null ? [] : [Math.max(creditLimit - used, 0) + creditsLeft];
  const bounds = [...byOperator, ...byPlan];
  return { usage, left: bounds.length === 0 ? null : Math.min(...bounds) };
}

export type Reserved = "reserved" | "month-full" | "no-credits";

export async function reserveTiles(
  db: Db,
  workspaceId: string,
  month: string,
  request: { tiles: number; limit: number | null },
  now: Date,
): Promise<Reserved> {
  if (plansFor(db) === null) {
    return (await reserveForMonth(db, workspaceId, month, request)) ? "reserved" : "month-full";
  }
  const { tiles, limit } = request;
  const used = usedTiles(workspaceId, month);
  const bought = sql`(${beyondPlan(sql`${used} + ${tiles}`)} - ${beyondPlan(used)})`;
  try {
    await runBatch(db, [
      ...ensurePlan(db, workspaceId, now),
      db
        .update(workspacePlan)
        .set({
          creditsLeft: sql`${workspacePlan.creditsLeft} - ${bought}`,
          refused: sql`case when ${bought} > ${workspacePlan.creditsLeft}
            or ${used} + ${tiles} > ${limit} then 1 else 0 end`,
        })
        .where(eq(workspacePlan.workspaceId, workspaceId)),
      addTiles(db, workspaceId, month, tiles),
    ]);
    return "reserved";
  } catch (error) {
    if (!isOverPlan(error)) throw error;
    const { tiles: spent } = await readUsage(db, workspaceId, month);
    return limit !== null && spent + tiles > limit ? "month-full" : "no-credits";
  }
}

const addTiles = (db: Db, workspaceId: string, month: string, tiles: number) =>
  db
    .insert(aiUsage)
    .values({ workspaceId, month, cells: tiles })
    .onConflictDoUpdate({
      target: [aiUsage.workspaceId, aiUsage.month],
      set: { cells: sql`${aiUsage.cells} + ${tiles}` },
    });

async function reserveForMonth(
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
  const used = usedTiles(workspaceId, month);
  const bought = sql`(${beyondPlan(used)} - ${beyondPlan(sql`${used} - ${tiles}`)})`;
  const isMetered = plansFor(db) !== null;
  await runBatch(db, [
    ...(isMetered
      ? [
          db
            .update(workspacePlan)
            .set({ creditsLeft: sql`${workspacePlan.creditsLeft} + ${bought}` })
            .where(eq(workspacePlan.workspaceId, workspaceId)),
        ]
      : []),
    db
      .update(aiUsage)
      .set({ cells: sql`max(${aiUsage.cells} - ${tiles}, 0)` })
      .where(ofMonth(workspaceId, month)),
  ]);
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
