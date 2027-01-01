import { and, count, desc, eq, isNotNull, sql } from "drizzle-orm";
import { stringKey, translation } from "../db/schema";
import type { Db } from "../platform";
import type { Project } from "./projects";
import { inJson } from "./string-filter";
import { announce } from "./webhook-events";
import { runTextBatch } from "./word-count";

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

export async function countTrashed(
  db: Db,
  target: Project,
  keyIds: readonly string[],
): Promise<number> {
  const [counted] = await db
    .select({ total: count() })
    .from(stringKey)
    .where(
      and(
        eq(stringKey.projectId, target.id),
        isNotNull(stringKey.deletedAt),
        inJson(stringKey.id, keyIds),
      ),
    );
  return counted?.total ?? 0;
}

export async function restoreKeys(
  db: Db,
  target: Project,
  keyIds: readonly string[],
  actorId: string | null,
  now: Date,
): Promise<number> {
  const deleted = and(
    eq(stringKey.projectId, target.id),
    isNotNull(stringKey.deletedAt),
    inJson(stringKey.id, keyIds),
  );
  const keys = await db
    .select({ key: stringKey.name, namespace: stringKey.namespace })
    .from(stringKey)
    .where(deleted)
    .orderBy(stringKey.name);
  if (keys.length === 0) return 0;
  const statements = [
    db.update(stringKey).set({ deletedAt: null }).where(deleted),
    ...announce(db, target, { event: { type: "key.restored", data: { keys } }, actorId, now }),
  ];
  await runTextBatch(db, target, statements, { keyIds });
  return keys.length;
}
