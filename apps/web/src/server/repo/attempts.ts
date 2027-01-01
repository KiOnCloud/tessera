import { and, eq, gt, lte, sql } from "drizzle-orm";
import { attempt } from "../db/schema";
import type { Db } from "../platform";
import { hashToken } from "../secret-token";

export type AttemptLimit = { key: string; most: number; windowMs: number };
export type Counted = { allowed: true } | { allowed: false; retryAfterSeconds: number };

export async function countWithin(
  db: Db,
  { key, most, windowMs }: AttemptLimit,
  now: Date,
): Promise<Counted> {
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
    .returning({ count: attempt.count, endsAt: attempt.endsAt });
  if (counted === undefined || counted.count <= most) return { allowed: true };
  const left = counted.endsAt.getTime() - now.getTime();
  return { allowed: false, retryAfterSeconds: Math.max(1, Math.ceil(left / 1000)) };
}

export async function countAttempts(
  db: Db,
  limits: readonly AttemptLimit[],
  now: Date,
): Promise<boolean> {
  let allowed = true;
  for (const limit of limits) {
    if (!(await countWithin(db, limit, now)).allowed) allowed = false;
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
