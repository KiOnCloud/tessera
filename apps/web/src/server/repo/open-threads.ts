import { WHOLE_STRING } from "@tessera/core/comments";
import { and, count, eq, exists, inArray, isNull, or, type SQL, sql } from "drizzle-orm";
import { comment, stringKey } from "../db/schema";
import type { Db } from "../platform";

const isOpenThread = and(isNull(comment.threadId), isNull(comment.closedAt));

export const hasOpenThread = (languages: readonly string[]): SQL =>
  exists(
    sql`(select 1 from ${comment} where ${and(
      eq(comment.keyId, stringKey.id),
      isOpenThread,
      or(isNull(comment.lang), inArray(comment.lang, [...languages])),
    )})`,
  );

export type OpenThreads = Record<string, number>;

export async function countOpenThreads(
  db: Db,
  keyIds: readonly string[],
): Promise<Map<string, OpenThreads>> {
  const rows = await db
    .select({ keyId: comment.keyId, lang: comment.lang, threads: count() })
    .from(comment)
    .where(and(inArray(comment.keyId, [...keyIds]), isOpenThread))
    .groupBy(comment.keyId, comment.lang);
  const byKey = new Map<string, OpenThreads>();
  for (const { keyId, lang, threads } of rows) {
    byKey.set(keyId, { ...byKey.get(keyId), [lang ?? WHOLE_STRING]: threads });
  }
  return byKey;
}
