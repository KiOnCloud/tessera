import { DEFAULT_NAMESPACE } from "@tessera/core/namespaces";
import { and, count, eq, isNull } from "drizzle-orm";
import { stringKey } from "../db/schema";
import type { Db } from "../platform";
import type { Project } from "./projects";

export type NamespaceCount = { namespace: string; keys: number };

export async function listNamespaces(db: Db, target: Project): Promise<NamespaceCount[]> {
  const found = await db
    .select({ namespace: stringKey.namespace, keys: count() })
    .from(stringKey)
    .where(and(eq(stringKey.projectId, target.id), isNull(stringKey.deletedAt)))
    .groupBy(stringKey.namespace)
    .orderBy(stringKey.namespace);
  return found.length === 0 ? [{ namespace: DEFAULT_NAMESPACE, keys: 0 }] : found;
}
