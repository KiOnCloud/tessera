import { and, count, eq, isNotNull, isNull, lte, notInArray, or, sql } from "drizzle-orm";
import { job } from "../db/schema";
import type { Db } from "../platform";

export const MAX_ATTEMPTS = 5;
export const LEASE_MS = 2 * 60_000;
const FIRST_RETRY_MS = 30_000;

export type NewJob = { id?: string; kind: string; payload: Record<string, string>; runAt: Date };
export type ClaimedJob = typeof job.$inferSelect;

export const jobInsert = (db: Db, { id, kind, payload, runAt }: NewJob) =>
  db
    .insert(job)
    .values({ id: id ?? crypto.randomUUID(), kind, payload, runAt, createdAt: runAt })
    .onConflictDoNothing();

export const reviveOrInsert = (db: Db, { id, runAt, ...entry }: NewJob & { id: string }) =>
  db
    .insert(job)
    .values({ ...entry, id, runAt, createdAt: runAt })
    .onConflictDoUpdate({
      target: job.id,
      set: { runAt, attempts: 0, leaseUntil: null, failedAt: null },
      setWhere: isNotNull(job.failedAt),
    });

export async function queueSettling(
  db: Db,
  { id, runAt, ...entry }: NewJob & { id: string },
  { now, withinMs }: { now: Date; withinMs: number },
): Promise<void> {
  const hasFailed = sql`${job.failedAt} is not null`;
  await db
    .insert(job)
    .values({ ...entry, id, runAt, createdAt: now })
    .onConflictDoUpdate({
      target: job.id,
      set: {
        runAt: sql`case when ${hasFailed} then excluded.run_at else min(excluded.run_at, ${job.createdAt} + ${withinMs}) end`,
        createdAt: sql`case when ${hasFailed} then excluded.created_at else ${job.createdAt} end`,
        attempts: 0,
        failedAt: null,
      },
      setWhere: or(isNull(job.leaseUntil), lte(job.leaseUntil, now)),
    });
}

export async function claimJob(
  db: Db,
  now: Date,
  except: readonly string[] = [],
): Promise<ClaimedJob | null> {
  const due = sql`(select ${job.id} from ${job} where ${and(
    isNull(job.failedAt),
    lte(job.runAt, now),
    except.length === 0 ? undefined : notInArray(job.kind, [...except]),
    or(isNull(job.leaseUntil), lte(job.leaseUntil, now)),
  )} order by ${job.runAt}, ${job.id} limit 1)`;
  const [claimed] = await db
    .update(job)
    .set({ attempts: sql`${job.attempts} + 1`, leaseUntil: new Date(now.getTime() + LEASE_MS) })
    .where(eq(job.id, due))
    .returning();
  return claimed ?? null;
}

const heldBy = (claimed: ClaimedJob) =>
  and(
    eq(job.id, claimed.id),
    eq(job.attempts, claimed.attempts),
    claimed.leaseUntil === null ? isNull(job.leaseUntil) : eq(job.leaseUntil, claimed.leaseUntil),
  );

export async function finishJob(db: Db, claimed: ClaimedJob): Promise<void> {
  await db.delete(job).where(heldBy(claimed));
}

export async function repeatJob(db: Db, claimed: ClaimedJob, runAt: Date): Promise<void> {
  await db.update(job).set({ runAt, attempts: 0, leaseUntil: null }).where(heldBy(claimed));
}

export async function retryJob(db: Db, claimed: ClaimedJob, now: Date): Promise<void> {
  const wait = FIRST_RETRY_MS * 2 ** (claimed.attempts - 1);
  await db
    .update(job)
    .set({ runAt: new Date(now.getTime() + wait), leaseUntil: null })
    .where(heldBy(claimed));
}

export async function giveUpJob(db: Db, claimed: ClaimedJob, now: Date): Promise<void> {
  await db.update(job).set({ failedAt: now, leaseUntil: null }).where(heldBy(claimed));
}

export async function countFailedJobs(db: Db): Promise<number> {
  const [row] = await db.select({ total: count() }).from(job).where(isNotNull(job.failedAt));
  return row?.total ?? 0;
}
