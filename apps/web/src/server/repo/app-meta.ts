import { inArray, sql } from "drizzle-orm";
import { appMeta } from "../db/schema";
import type { Db } from "../platform";

const lastCheckedAtKey = "health.last_checked_at";
const checkCountKey = "health.check_count";

export type HealthRecord = {
  checks: number;
  lastCheckedAt: string;
};

export async function recordHealthCheck(db: Db, now: Date): Promise<HealthRecord> {
  await db.batch([
    db
      .insert(appMeta)
      .values({ key: lastCheckedAtKey, value: now.toISOString(), updatedAt: now })
      .onConflictDoUpdate({
        target: appMeta.key,
        set: { value: now.toISOString(), updatedAt: now },
      }),
    db
      .insert(appMeta)
      .values({ key: checkCountKey, value: "1", updatedAt: now })
      .onConflictDoUpdate({
        target: appMeta.key,
        set: { value: sql`CAST(${appMeta.value} AS INTEGER) + 1`, updatedAt: now },
      }),
  ]);

  const rows = await db
    .select({ key: appMeta.key, value: appMeta.value })
    .from(appMeta)
    .where(inArray(appMeta.key, [lastCheckedAtKey, checkCountKey]));
  const values = new Map(rows.map((row) => [row.key, row.value]));

  return {
    checks: Number(values.get(checkCountKey) ?? 0),
    lastCheckedAt: values.get(lastCheckedAtKey) ?? now.toISOString(),
  };
}
