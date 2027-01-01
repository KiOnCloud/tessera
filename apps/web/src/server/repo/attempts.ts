import { and, eq, gt, lte, sql } from "drizzle-orm";
import { attempt } from "../db/schema";
import type { Db } from "../platform";
import { hashToken } from "../secret-token";

export type AttemptLimit = { key: string; most: number; windowMs: number };

export async function countAttempts(
  db: Db,
  limits: readonly AttemptLimit[],
  now: Date,
): Promise<boolean> {
  let allowed = true;
  for (const { key, most, windowMs } of limits) {
    const endsAt = new Date(now.getTime() + windowMs);
    const over = lte(attempt.endsAt, now);
    const [counted] = await db
      .insert(attempt)
      .values({ key: await hashToken(key), count: 1, endsAt })
      .onConflictDoUpdate({
        target: attempt.key,
        set: {
          count: sql`case when ${over} then 1 else ${attempt.count} + 1 end`,
          endsAt: sql`case when ${over} then ${endsAt.getTime()} else ${attempt.endsAt} end`,
        },
      })
      .returning({ count: attempt.count });
    if ((counted?.count ?? 0) > most) allowed = false;
  }
  return allowed;
}

export async function takeBackAttempts(db: Db, limits: readonly AttemptLimit[]): Promise<void> {
  for (const { key } of limits) {
    await db
      .update(attempt)
      .set({ count: sql`${attempt.count} - 1` })
      .where(and(eq(attempt.key, await hashToken(key)), gt(attempt.count, 0)));
  }
}

export async function forgetAttempts(db: Db, now: Date): Promise<void> {
  await db.delete(attempt).where(lte(attempt.endsAt, now));
}
