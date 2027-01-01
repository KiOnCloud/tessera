import { and, count, desc, eq, isNotNull, sql } from "drizzle-orm";
import { stringKey, translation } from "../db/schema";
import type { Db } from "../platform";
import type { Project } from "./projects";
import { inJson } from "./string-filter";

export const TRASH_PAGE = 100;

export type DeletedKey = {
  id: string;
  namespace: string;
  name: string;
  sourceText: string;
  deletedAt: Date | null;
  translations: number;
};

export async function listTrash(
  db: Db,
  target: Project,
): Promise<{ total: number; keys: DeletedKey[] }> {
  const deleted = and(eq(stringKey.projectId, target.id), isNotNull(stringKey.deletedAt));
  const [counted] = await db.select({ total: count() }).from(stringKey).where(deleted);
  const keys = await db
    .select({
      id: stringKey.id,
      namespace: stringKey.namespace,
      name: stringKey.name,
      sourceText: stringKey.sourceText,
      deletedAt: stringKey.deletedAt,
      translations: sql<number>`(select count(*) from ${translation}
        where ${translation.keyId} = ${stringKey.id})`,
    })
    .from(stringKey)
    .where(deleted)
    .orderBy(desc(stringKey.deletedAt), stringKey.name)
    .limit(TRASH_PAGE);
  return { total: counted?.total ?? 0, keys };
}

export async function restoreKeys(
  db: Db,
  target: Project,
  keyIds: readonly string[],
): Promise<void> {
  await db
    .update(stringKey)
    .set({ deletedAt: null })
    .where(and(eq(stringKey.projectId, target.id), inJson(stringKey.id, keyIds)));
}
